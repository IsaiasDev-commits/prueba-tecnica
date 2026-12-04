using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace InternetCash.Application.Services;

public class CashAppService
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly IStoredProcedures _sp;
    private readonly IClock _clock;

    public CashAppService(IAppDbContext db, ICurrentUser current, IStoredProcedures sp, IClock clock)
    {
        _db = db;
        _current = current;
        _sp = sp;
        _clock = clock;
    }

    public async Task<IReadOnlyList<CashDto>> ListAsync(CancellationToken ct = default) =>
        await Project(_db.Cashes.AsNoTracking().OrderBy(c => c.CashDescription)).ToListAsync(ct);

    public async Task<CashDto> GetAsync(int id, CancellationToken ct = default) =>
        await Project(_db.Cashes.Where(c => c.CashId == id)).FirstOrDefaultAsync(ct)
        ?? throw new NotFoundException("Caja no encontrada.");

    /// <summary>Cajas asignadas al cajero autenticado.</summary>
    public async Task<IReadOnlyList<CashDto>> MyCashesAsync(CancellationToken ct = default) =>
        await Project(_db.Cashes.Where(c => c.UserCashes.Any(uc => uc.UserId == _current.UserId)).OrderBy(c => c.CashDescription))
            .ToListAsync(ct);

    public async Task<CashDto> CreateAsync(CashRequest request, CancellationToken ct = default)
    {
        Validate(request);
        var cash = new Cash { CashDescription = request.CashDescription.Trim(), Active = request.Active };
        _db.Cashes.Add(cash);
        await _db.SaveChangesAsync(ct);
        return await GetAsync(cash.CashId, ct);
    }

    public async Task<CashDto> UpdateAsync(int id, CashRequest request, CancellationToken ct = default)
    {
        Validate(request);
        var cash = await _db.Cashes.FirstOrDefaultAsync(c => c.CashId == id, ct) ?? throw new NotFoundException("Caja no encontrada.");
        if (!request.Active && cash.Active)
        {
            await EnsureNoOpenSessionAsync(id, ct);
            // Misma regla que al eliminar: sus turnos quedarían sin poder atenderse.
            await EnsureNoActiveTurnsAsync(id,
                "No se puede desactivar la caja: tiene turnos pendientes o en atención. Reasígnelos a otra caja o anúlelos primero.", ct);
        }
        cash.CashDescription = request.CashDescription.Trim();
        cash.Active = request.Active;
        await _db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task DeleteAsync(int id, CancellationToken ct = default)
    {
        var cash = await _db.Cashes.FirstOrDefaultAsync(c => c.CashId == id, ct) ?? throw new NotFoundException("Caja no encontrada.");
        await EnsureNoOpenSessionAsync(id, ct);
        await EnsureNoActiveTurnsAsync(id, "La caja tiene turnos pendientes o en atención.", ct);
        cash.IsDeleted = true;
        cash.Active = false;
        _db.UserCashes.RemoveRange(await _db.UserCashes.Where(uc => uc.CashId == id).ToListAsync(ct));
        await _db.SaveChangesAsync(ct);
    }

    /// <summary>Asigna un cajero a la caja (máximo 2) mediante stored procedure con bloqueo.</summary>
    public async Task<CashDto> AssignUserAsync(int cashId, int userId, CancellationToken ct = default)
    {
        var cash = await _db.Cashes.AsNoTracking().FirstOrDefaultAsync(c => c.CashId == cashId, ct)
                   ?? throw new NotFoundException("Caja no encontrada.");
        if (!cash.Active) throw new BusinessRuleException("La caja está inactiva.");
        var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.UserId == userId, ct)
                   ?? throw new NotFoundException("Usuario no encontrado.");
        if (user.RolId != Roles.CashierId) throw new BusinessRuleException("Solo se pueden asignar usuarios con rol Cajero.");
        if (user.StatusId != UserStatuses.Active) throw new BusinessRuleException("El cajero debe estar activo.");

        await _sp.AssignUserToCashAsync(cashId, userId, _current.UserId, ct);
        return await GetAsync(cashId, ct);
    }

    public async Task<CashDto> UnassignUserAsync(int cashId, int userId, CancellationToken ct = default)
    {
        var assignment = await _db.UserCashes.FirstOrDefaultAsync(uc => uc.CashId == cashId && uc.UserId == userId, ct)
                         ?? throw new NotFoundException("El cajero no está asignado a esta caja.");
        if (await _db.CashSessions.AnyAsync(s => s.CashId == cashId && s.UserId == userId && s.EndDate == null, ct))
            throw new BusinessRuleException("El cajero está operando la caja; debe cerrarla antes de ser desasignado.");
        _db.UserCashes.Remove(assignment);
        await _db.SaveChangesAsync(ct);
        return await GetAsync(cashId, ct);
    }

    /// <summary>El cajero abre la caja en exclusiva. Falla con 409 si otro cajero la está usando.</summary>
    public async Task<CashSessionDto> OpenSessionAsync(int cashId, CancellationToken ct = default)
    {
        var sessionId = await _sp.OpenCashSessionAsync(cashId, _current.UserId, SecurityPolicy.CashSessionStaleMinutes, ct);
        return await _db.CashSessions.Where(s => s.CashSessionId == sessionId)
            .Select(s => new CashSessionDto(s.CashSessionId, s.CashId, s.Cash!.CashDescription, s.UserId, s.StartDate))
            .FirstAsync(ct);
    }

    public async Task CloseSessionAsync(int cashId, CancellationToken ct = default)
    {
        var session = await _db.CashSessions
                          .FirstOrDefaultAsync(s => s.CashId == cashId && s.UserId == _current.UserId && s.EndDate == null, ct)
                      ?? throw new NotFoundException("No tiene una sesión abierta en esta caja.");
        if (await _db.Turns.AnyAsync(t => t.CashId == cashId && t.UserCashierId == _current.UserId && t.StatusId == TurnStatuses.InAttention, ct))
            throw new BusinessRuleException("Finalice el turno en atención antes de cerrar la caja.");
        session.EndDate = _clock.UtcNow;
        await _db.SaveChangesAsync(ct);
    }

    public async Task<CashSessionDto?> MySessionAsync(CancellationToken ct = default) =>
        await _db.CashSessions.Where(s => s.UserId == _current.UserId && s.EndDate == null)
            .Select(s => new CashSessionDto(s.CashSessionId, s.CashId, s.Cash!.CashDescription, s.UserId, s.StartDate))
            .FirstOrDefaultAsync(ct);

    private async Task EnsureNoOpenSessionAsync(int cashId, CancellationToken ct)
    {
        if (await _db.CashSessions.AnyAsync(s => s.CashId == cashId && s.EndDate == null, ct))
            throw new BusinessRuleException("La caja está siendo operada por un cajero en este momento.");
    }

    private async Task EnsureNoActiveTurnsAsync(int cashId, string message, CancellationToken ct)
    {
        if (await _db.Turns.AnyAsync(t => t.CashId == cashId &&
                                          (t.StatusId == TurnStatuses.Pending || t.StatusId == TurnStatuses.InAttention), ct))
            throw new BusinessRuleException(message);
    }

    private static void Validate(CashRequest request)
    {
        var errors = new RuleErrors();
        errors.AddIf("cashDescription", CommonRules.ValidateRequired(request.CashDescription, "La descripción", 50));
        errors.ThrowIfAny();
    }

    private IQueryable<CashDto> Project(IQueryable<Cash> query) =>
        query.Select(c => new CashDto(
            c.CashId, c.CashDescription, c.Active,
            c.UserCashes.OrderBy(uc => uc.AssignDate)
                .Select(uc => new CashUserDto(uc.UserId, uc.User!.Username, uc.User.FullName, uc.AssignDate)).ToList(),
            _db.CashSessions.Where(s => s.CashId == c.CashId && s.EndDate == null).Select(s => (int?)s.UserId).FirstOrDefault(),
            _db.CashSessions.Where(s => s.CashId == c.CashId && s.EndDate == null).Select(s => s.User!.Username).FirstOrDefault(),
            _db.CashSessions.Where(s => s.CashId == c.CashId && s.EndDate == null).Select(s => (DateTime?)s.StartDate).FirstOrDefault()));
}

/// <summary>
/// Operación de caja en curso: transacción que mantiene bloqueada la sesión de caja del cajero
/// hasta el commit. Mientras dure, un logout / cierre de caja / apertura concurrente espera.
/// </summary>
public sealed class CashOperation : IAsyncDisposable
{
    private readonly IDbContextTransaction _tx;

    internal CashOperation(IDbContextTransaction tx, Turn? turn)
    {
        _tx = tx;
        Turn = turn;
    }

    /// <summary>Turno bloqueado por la operación (null si la operación es solo sobre la caja).</summary>
    public Turn? Turn { get; }

    public Task CommitAsync(CancellationToken ct) => _tx.CommitAsync(ct);

    public ValueTask DisposeAsync() => _tx.DisposeAsync();
}

/// <summary>
/// Garantiza que solo el cajero que tiene abierta la caja opere sobre ella, de forma transaccional:
/// la verificación de la sesión y el bloqueo de su fila ocurren en la misma sentencia y el bloqueo
/// se mantiene hasta el commit de la operación.
/// </summary>
public class CashOperationGuard
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly IClock _clock;
    private readonly IStoredProcedures _sp;

    public CashOperationGuard(IAppDbContext db, ICurrentUser current, IClock clock, IStoredProcedures sp)
    {
        _db = db;
        _current = current;
        _clock = clock;
        _sp = sp;
    }

    /// <summary>Inicia una operación sobre la caja (requiere tenerla abierta).</summary>
    public async Task<CashOperation> BeginAsync(int cashId, CancellationToken ct)
    {
        var tx = await _db.Database.BeginTransactionAsync(ct);
        try
        {
            await LockAsync(cashId, ct);
            return new CashOperation(tx, null);
        }
        catch
        {
            await tx.DisposeAsync();
            throw;
        }
    }

    /// <summary>
    /// Inicia una operación sobre un turno: bloquea la sesión de la caja del turno y lo carga ya dentro del bloqueo.
    /// Con <paramref name="requireInAttention"/> exige que el turno esté siendo atendido por el cajero actual.
    /// </summary>
    public async Task<CashOperation> BeginTurnAsync(int turnId, bool requireInAttention, CancellationToken ct)
    {
        var cashId = await _db.Turns.AsNoTracking().Where(t => t.TurnId == turnId).Select(t => (int?)t.CashId).FirstOrDefaultAsync(ct)
                     ?? throw new NotFoundException("Turno no encontrado.");
        var tx = await _db.Database.BeginTransactionAsync(ct);
        try
        {
            await LockAsync(cashId, ct);
            var turn = await _db.Turns.FirstOrDefaultAsync(t => t.TurnId == turnId, ct)
                       ?? throw new NotFoundException("Turno no encontrado.");
            if (turn.CashId != cashId)
                throw new ConflictException("El turno fue reasignado a otra caja. Actualice e intente nuevamente.");
            if (requireInAttention && (turn.StatusId != TurnStatuses.InAttention || turn.UserCashierId != _current.UserId))
                throw new BusinessRuleException($"El turno {turn.Description} no está siendo atendido por usted.");
            return new CashOperation(tx, turn);
        }
        catch
        {
            await tx.DisposeAsync();
            throw;
        }
    }

    private async Task LockAsync(int cashId, CancellationToken ct)
    {
        if (!await _sp.LockCashSessionAsync(cashId, _current.UserId, _clock.UtcNow, ct))
            throw new ConflictException("Debe tener abierta la caja para realizar operaciones (otro cajero podría estar usándola o su sesión de caja finalizó).");
    }

    public Attention BuildAttention(Turn turn, int clientId, string attentionTypeId, string? detail) => new()
    {
        TurnId = turn.TurnId,
        ClientId = clientId,
        AttentionTypeId = attentionTypeId,
        AttentionStatusId = TurnStatuses.Attended,
        UserCashierId = _current.UserId,
        AttentionDate = _clock.UtcNow,
        Detail = detail
    };
}

/// <summary>
/// Cierre de sesiones de un usuario. Libera sus cajas abiertas y devuelve a la cola (PEN) los turnos
/// que tenía en atención, para que no queden abandonados en EAT. Debe ejecutarse dentro de una transacción.
/// </summary>
public class SessionTerminator
{
    private readonly IAppDbContext _db;
    private readonly IClock _clock;
    private readonly IStoredProcedures _sp;

    public SessionTerminator(IAppDbContext db, IClock clock, IStoredProcedures sp)
    {
        _db = db;
        _clock = clock;
        _sp = sp;
    }

    /// <summary>
    /// Bloquea la fila del usuario hasta el fin de la transacción actual: serializa los inicios de sesión
    /// concurrentes del mismo usuario (contador de intentos y sesión única consistentes).
    /// </summary>
    public Task LockUserAsync(int userId, CancellationToken ct) => _sp.LockUserAsync(userId, ct);

    /// <summary>Cierra todas las sesiones de login (invalida los JWT emitidos) y libera la caja.</summary>
    public async Task CloseUserSessionsAsync(int userId, CancellationToken ct)
    {
        var now = _clock.UtcNow;
        foreach (var s in await _db.UserSessions.Where(s => s.UserId == userId && s.Active).ToListAsync(ct))
        {
            s.Active = false;
            s.EndDate = now;
        }
        await _db.SaveChangesAsync(ct);
        await ReleaseCashAsync(userId, ct);
    }

    /// <summary>Cierra las sesiones de caja del usuario y devuelve a PEN sus turnos en atención.</summary>
    public async Task ReleaseCashAsync(int userId, CancellationToken ct)
    {
        // 1) Primero se bloquea la sesión de caja: espera a que termine cualquier operación de caja en curso.
        //    La fecha de cierre se toma después del bloqueo, de modo que refleja el orden real de las operaciones.
        var open = await _db.CashSessions.Where(c => c.UserId == userId && c.EndDate == null).ToListAsync(ct);
        foreach (var cs in open)
            await _sp.LockCashSessionAsync(cs.CashId, userId, _clock.UtcNow, ct);
        var now = _clock.UtcNow;
        foreach (var cs in open) cs.EndDate = now;
        await _db.SaveChangesAsync(ct);

        // 2) Luego los turnos, leídos después de obtener el bloqueo (ven el estado ya confirmado).
        foreach (var t in await _db.Turns.Where(t => t.UserCashierId == userId && t.StatusId == TurnStatuses.InAttention).ToListAsync(ct))
        {
            t.StatusId = TurnStatuses.Pending;
            t.UserCashierId = null;
            t.CalledAt = null;
        }
        await _db.SaveChangesAsync(ct);
    }
}
