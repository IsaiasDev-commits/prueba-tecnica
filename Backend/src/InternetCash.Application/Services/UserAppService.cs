using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Dtos.Users;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

public class UserAppService
{
    private static readonly string[] AssignableStatuses = { UserStatuses.Active, UserStatuses.Inactive, UserStatuses.Blocked };

    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly IPasswordHasher _hasher;
    private readonly IClock _clock;
    private readonly SessionTerminator _sessions;

    public UserAppService(IAppDbContext db, ICurrentUser current, IPasswordHasher hasher,
        IClock clock, SessionTerminator sessions)
    {
        _sessions = sessions;
        _db = db;
        _current = current;
        _hasher = hasher;
        _clock = clock;
    }

    public async Task<PagedResult<UserDto>> ListAsync(UserFilter filter, int page = 1, int pageSize = Paging.DefaultPageSize,
        CancellationToken ct = default)
    {
        Paging.EnsureValid(page, pageSize);
        var query = _db.Users.AsNoTracking();
        if (!_current.IsInRole(Roles.Admin))
            query = query.Where(u => u.RolId != Roles.AdminId);
        if (filter.RolId is { } rolId) query = query.Where(u => u.RolId == rolId);
        if (!string.IsNullOrWhiteSpace(filter.StatusId)) query = query.Where(u => u.StatusId == filter.StatusId);
        if (!string.IsNullOrWhiteSpace(filter.Search))
        {
            var s = filter.Search.Trim();
            query = query.Where(u => u.Username.Contains(s) || u.FullName.Contains(s) || u.Email.Contains(s));
        }
        return await query.OrderBy(u => u.Username).ToDto(_db).ToPageAsync(page, pageSize, ct); // username es único
    }

    public async Task<UserDto> GetAsync(int id, CancellationToken ct = default)
    {
        var dto = await _db.Users.Where(u => u.UserId == id).ToDto(_db).FirstOrDefaultAsync(ct)
                  ?? throw new NotFoundException("Usuario no encontrado.");
        if (dto.RolId == Roles.AdminId && !_current.IsInRole(Roles.Admin))
            throw new ForbiddenException("No tiene permisos para consultar este usuario.");
        return dto;
    }

    /// <summary>Usuarios pendientes de aprobación (admin: todos; gestor: creados por él).</summary>
    public async Task<IReadOnlyList<UserDto>> PendingAsync(CancellationToken ct = default)
    {
        var query = _db.Users.AsNoTracking().Where(u => u.StatusId == UserStatuses.Pending);
        if (!_current.IsInRole(Roles.Admin)) query = query.Where(u => u.UserCreate == _current.UserId);
        return await query.OrderBy(u => u.CreationDate).ToDto(_db).ToListAsync(ct);
    }

    public async Task<UserDto> CreateAsync(CreateUserRequest request, CancellationToken ct = default)
    {
        var user = await BuildNewUserAsync(request, ct);
        _db.Users.Add(user);
        await _db.SaveUniqueAsync(NewUserValidation.DuplicateUser, ct);
        return await GetAsync(user.UserId, ct);
    }

    public async Task<UserDto> UpdateAsync(int id, UpdateUserRequest request, CancellationToken ct = default)
    {
        var user = await FindManageableAsync(id, ct);

        var errors = new RuleErrors();
        var username = request.Username?.Trim() ?? string.Empty;
        var email = request.Email?.Trim() ?? string.Empty;
        errors.AddIf("username", UserRules.ValidateUsername(username));
        errors.AddIf("fullName", UserRules.ValidateFullName(request.FullName));
        errors.AddIf("email", CommonRules.ValidateEmail(email, FieldLengths.Users.Email));
        if (!NewUserValidation.ManageableRoles.Contains(request.RolId)) errors.Add("rolId", "Solo se permiten los roles Gestor o Cajero.");
        if (!string.IsNullOrEmpty(request.Password)) errors.AddIf("password", UserRules.ValidatePassword(request.Password));
        if (!errors.HasErrors)
        {
            if (await _db.Users.IgnoreQueryFilters().AnyAsync(u => u.UserId != id && u.Username == username, ct))
                errors.Add("username", "El nombre de usuario ya existe.");
            if (await _db.Users.AnyAsync(u => u.UserId != id && u.Email == email, ct))
                errors.Add("email", "El correo ya está registrado.");
        }
        errors.ThrowIfAny();

        // Un cambio de rol o de contraseña invalida las sesiones y JWT emitidos (el rol viaja en el token).
        var invalidateSessions = user.RolId != request.RolId || !string.IsNullOrEmpty(request.Password);
        await using var tx = await _db.BeginTransactionAsync(ct);
        if (invalidateSessions) await _sessions.CloseUserSessionsAsync(id, ct);

        if (user.RolId != request.RolId && request.RolId != Roles.CashierId)
        {
            // Si deja de ser cajero se liberan sus asignaciones de caja.
            var assignments = await _db.UserCashes.Where(uc => uc.UserId == id).ToListAsync(ct);
            _db.UserCashes.RemoveRange(assignments);
        }

        user.Username = username;
        user.FullName = request.FullName.Trim();
        user.Email = email;
        user.RolId = request.RolId;
        if (!string.IsNullOrEmpty(request.Password)) user.Password = _hasher.Hash(request.Password);
        await _db.SaveUniqueAsync(NewUserValidation.DuplicateUser, ct);
        await tx.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<UserDto> ChangeStatusAsync(int id, ChangeUserStatusRequest request, CancellationToken ct = default)
    {
        var user = await FindManageableAsync(id, ct);
        if (!AssignableStatuses.Contains(request.StatusId))
            throw new ValidationException("statusId", "Estado no permitido. Use ACT, INA o BLO.");
        user.ChangeStatus(request.StatusId);

        await using var tx = await _db.BeginTransactionAsync(ct);
        if (request.StatusId != UserStatuses.Active) await _sessions.CloseUserSessionsAsync(id, ct);
        await _db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<UserDto> ApproveAsync(int id, CancellationToken ct = default)
    {
        var user = await FindManageableAsync(id, ct);
        user.Approve(_current.UserId, _clock.UtcNow);
        await _db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task RejectAsync(int id, CancellationToken ct = default)
    {
        var user = await FindManageableAsync(id, ct);
        user.Reject(_current.UserId, _clock.UtcNow);
        await _db.SaveChangesAsync(ct);
    }

    /// <summary>Eliminación lógica.</summary>
    public async Task DeleteAsync(int id, CancellationToken ct = default)
    {
        var user = await FindManageableAsync(id, ct);
        await using var tx = await _db.BeginTransactionAsync(ct);
        await _sessions.CloseUserSessionsAsync(id, ct);
        user.Delete();
        var assignments = await _db.UserCashes.Where(uc => uc.UserId == id).ToListAsync(ct);
        _db.UserCashes.RemoveRange(assignments);
        await _db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    /// <summary>Carga masiva desde .xlsx/.csv. Columnas: username, fullname, email, password, rol.</summary>
    private async Task<User> BuildNewUserAsync(CreateUserRequest request, CancellationToken ct)
    {
        var isAdmin = _current.IsInRole(Roles.Admin);
        var errors = new RuleErrors();
        var username = request.Username?.Trim() ?? string.Empty;
        var email = request.Email?.Trim() ?? string.Empty;

        NewUserValidation.Validate(errors, username, request.FullName, email, request.RolId);
        errors.AddIf("password", UserRules.ValidatePassword(request.Password));

        if (!errors.HasErrors)
        {
            if (await _db.Users.IgnoreQueryFilters().AnyAsync(u => u.Username == username, ct))
                errors.Add("username", NewUserValidation.UsernameTaken);
            if (await _db.Users.AnyAsync(u => u.Email == email, ct))
                errors.Add("email", NewUserValidation.EmailTaken);
        }
        errors.ThrowIfAny();

        // Admin: aprobado automáticamente. Gestor: requiere aprobación de un administrador.
        return User.Register(username, request.FullName.Trim(), email, _hasher.Hash(request.Password), request.RolId,
            _current.UserId, isAdmin, _clock.UtcNow);
    }

    private async Task<User> FindManageableAsync(int id, CancellationToken ct)
    {
        var user = await _db.Users.FirstOrDefaultAsync(u => u.UserId == id, ct)
                   ?? throw new NotFoundException("Usuario no encontrado.");
        if (!NewUserValidation.ManageableRoles.Contains(user.RolId))
            throw new ForbiddenException("Solo se pueden gestionar usuarios Gestores o Cajeros.");
        if (user.UserId == _current.UserId)
            throw new BusinessRuleException("No puede modificar su propio usuario desde esta opción.");
        return user;
    }
}
