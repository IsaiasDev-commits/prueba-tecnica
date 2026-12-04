using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

public class UserAppService
{
    private static readonly int[] ManageableRoles = { Roles.ManagerId, Roles.CashierId };
    private static readonly string[] AssignableStatuses = { UserStatuses.Active, UserStatuses.Inactive, UserStatuses.Blocked };

    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly IPasswordHasher _hasher;
    private readonly ISpreadsheetReader _reader;
    private readonly IClock _clock;
    private readonly SessionTerminator _sessions;

    public UserAppService(IAppDbContext db, ICurrentUser current, IPasswordHasher hasher,
        ISpreadsheetReader reader, IClock clock, SessionTerminator sessions)
    {
        _sessions = sessions;
        _db = db;
        _current = current;
        _hasher = hasher;
        _reader = reader;
        _clock = clock;
    }

    public async Task<IReadOnlyList<UserDto>> ListAsync(UserFilter filter, CancellationToken ct = default)
    {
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
        return await query.OrderBy(u => u.Username).ToDto(_db).ToListAsync(ct);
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
        var user = await BuildNewUserAsync(request, ct, pendingUsernames: null, pendingEmails: null);
        _db.Users.Add(user);
        await SaveUniqueAsync(ct);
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
        errors.AddIf("email", CommonRules.ValidateEmail(email, 100));
        if (!ManageableRoles.Contains(request.RolId)) errors.Add("rolId", "Solo se permiten los roles Gestor o Cajero.");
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
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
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
        await SaveUniqueAsync(ct);
        await tx.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<UserDto> ChangeStatusAsync(int id, ChangeUserStatusRequest request, CancellationToken ct = default)
    {
        var user = await FindManageableAsync(id, ct);
        if (!AssignableStatuses.Contains(request.StatusId))
            throw new ValidationException("statusId", "Estado no permitido. Use ACT, INA o BLO.");
        if (user.StatusId == UserStatuses.Pending)
            throw new BusinessRuleException("El usuario está pendiente de aprobación; apruébelo o recházelo primero.");

        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        if (request.StatusId != UserStatuses.Active) await _sessions.CloseUserSessionsAsync(id, ct);
        user.StatusId = request.StatusId;
        if (request.StatusId == UserStatuses.Active) user.FailedAttempts = 0;
        await _db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<UserDto> ApproveAsync(int id, CancellationToken ct = default)
    {
        var user = await FindManageableAsync(id, ct);
        if (user.StatusId != UserStatuses.Pending)
            throw new BusinessRuleException("El usuario no está pendiente de aprobación.");
        user.StatusId = UserStatuses.Active;
        user.FailedAttempts = 0; // como al reactivar (ACT): los intentos fallidos mientras estaba pendiente no se heredan
        user.UserApproval = _current.UserId;
        user.DateApproval = _clock.UtcNow;
        await _db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task RejectAsync(int id, CancellationToken ct = default)
    {
        var user = await FindManageableAsync(id, ct);
        if (user.StatusId != UserStatuses.Pending)
            throw new BusinessRuleException("El usuario no está pendiente de aprobación.");
        user.StatusId = UserStatuses.Inactive;
        user.UserApproval = _current.UserId;
        user.DateApproval = _clock.UtcNow;
        user.IsDeleted = true;
        await _db.SaveChangesAsync(ct);
    }

    /// <summary>Eliminación lógica.</summary>
    public async Task DeleteAsync(int id, CancellationToken ct = default)
    {
        var user = await FindManageableAsync(id, ct);
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        await _sessions.CloseUserSessionsAsync(id, ct);
        user.IsDeleted = true;
        user.StatusId = UserStatuses.Inactive;
        var assignments = await _db.UserCashes.Where(uc => uc.UserId == id).ToListAsync(ct);
        _db.UserCashes.RemoveRange(assignments);
        await _db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    /// <summary>Carga masiva desde .xlsx/.csv. Columnas: username, fullname, email, password, rol.</summary>
    public async Task<BulkResult> BulkCreateAsync(Stream content, string fileName, CancellationToken ct = default)
    {
        var rows = _reader.Read(content, fileName);
        if (rows.Count == 0) throw new BusinessRuleException("El archivo no contiene filas de datos.");

        var roleMap = await _db.Roles.ToDictionaryAsync(r => r.RolName.ToUpperInvariant(), r => r.RolId, ct);
        var errors = new List<BulkRowError>();
        var created = new List<User>();
        var usernames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var emails = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        for (var i = 0; i < rows.Count; i++)
        {
            var row = rows[i];
            var rowNumber = i + 2; // fila 1 = cabecera
            var rolText = Get(row, "rol").ToUpperInvariant();
            int rolId = int.TryParse(rolText, out var parsed) ? parsed : roleMap.GetValueOrDefault(rolText);

            var request = new CreateUserRequest(Get(row, "username"), Get(row, "fullname"), Get(row, "email"),
                Get(row, "password"), rolId);
            try
            {
                var user = await BuildNewUserAsync(request, ct, usernames, emails);
                created.Add(user);
                usernames.Add(user.Username);
                emails.Add(user.Email);
            }
            catch (ValidationException ex)
            {
                errors.Add(new BulkRowError(rowNumber, string.Join(" ", ex.Errors.SelectMany(e => e.Value))));
            }
            catch (AppException ex)
            {
                errors.Add(new BulkRowError(rowNumber, ex.Message));
            }
        }

        if (created.Count > 0)
        {
            _db.Users.AddRange(created);
            await SaveUniqueAsync(ct);
        }
        return new BulkResult(rows.Count, created.Count, errors);
    }

    private async Task<User> BuildNewUserAsync(CreateUserRequest request, CancellationToken ct,
        ISet<string>? pendingUsernames, ISet<string>? pendingEmails)
    {
        var isAdmin = _current.IsInRole(Roles.Admin);
        var errors = new RuleErrors();
        var username = request.Username?.Trim() ?? string.Empty;
        var email = request.Email?.Trim() ?? string.Empty;

        errors.AddIf("username", UserRules.ValidateUsername(username));
        errors.AddIf("fullName", UserRules.ValidateFullName(request.FullName));
        errors.AddIf("email", CommonRules.ValidateEmail(email, 100));
        errors.AddIf("password", UserRules.ValidatePassword(request.Password));
        if (!ManageableRoles.Contains(request.RolId))
            errors.Add("rolId", "Solo se pueden crear usuarios con rol Gestor o Cajero.");

        if (!errors.HasErrors)
        {
            if (pendingUsernames?.Contains(username) == true ||
                await _db.Users.IgnoreQueryFilters().AnyAsync(u => u.Username == username, ct))
                errors.Add("username", "El nombre de usuario ya existe.");
            if (pendingEmails?.Contains(email) == true || await _db.Users.AnyAsync(u => u.Email == email, ct))
                errors.Add("email", "El correo ya está registrado.");
        }
        errors.ThrowIfAny();

        var now = _clock.UtcNow;
        return new User
        {
            Username = username,
            FullName = request.FullName.Trim(),
            Email = email,
            Password = _hasher.Hash(request.Password),
            RolId = request.RolId,
            CreationDate = now,
            UserCreate = _current.UserId,
            // Admin: aprobado automáticamente. Gestor: requiere aprobación de un administrador.
            StatusId = isAdmin ? UserStatuses.Active : UserStatuses.Pending,
            UserApproval = isAdmin ? _current.UserId : null,
            DateApproval = isAdmin ? now : null
        };
    }

    private async Task<User> FindManageableAsync(int id, CancellationToken ct)
    {
        var user = await _db.Users.FirstOrDefaultAsync(u => u.UserId == id, ct)
                   ?? throw new NotFoundException("Usuario no encontrado.");
        if (!ManageableRoles.Contains(user.RolId))
            throw new ForbiddenException("Solo se pueden gestionar usuarios Gestores o Cajeros.");
        if (user.UserId == _current.UserId)
            throw new BusinessRuleException("No puede modificar su propio usuario desde esta opción.");
        return user;
    }

    /// <summary>Guarda cambios traduciendo violaciones de índice único (carreras concurrentes) a 409.</summary>
    private async Task SaveUniqueAsync(CancellationToken ct)
    {
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException?.Message.Contains("UNIQUE", StringComparison.OrdinalIgnoreCase) == true
                                           || ex.InnerException?.Message.Contains("duplicate", StringComparison.OrdinalIgnoreCase) == true)
        {
            throw new ConflictException("El nombre de usuario o correo ya existe.");
        }
    }

    private static string Get(IReadOnlyDictionary<string, string> row, string key) =>
        row.TryGetValue(key, out var v) ? v.Trim() : string.Empty;
}
