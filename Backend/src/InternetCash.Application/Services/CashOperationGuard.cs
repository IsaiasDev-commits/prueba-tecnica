using InternetCash.Application.Abstractions;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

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
        var tx = await _db.BeginTransactionAsync(ct);
        try
        {
            var sessionId = await LockAsync(cashId, ct);
            return new CashOperation(tx, sessionId, null);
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
        var tx = await _db.BeginTransactionAsync(ct);
        try
        {
            var sessionId = await LockAsync(cashId, ct);
            var turn = await _db.Turns.FirstOrDefaultAsync(t => t.TurnId == turnId, ct)
                       ?? throw new NotFoundException("Turno no encontrado.");
            if (turn.CashId != cashId)
                throw new ConflictException("El turno fue reasignado a otra caja. Actualice e intente nuevamente.");
            if (requireInAttention) turn.EnsureAttendedBy(_current.UserId);
            return new CashOperation(tx, sessionId, turn);
        }
        catch
        {
            await tx.DisposeAsync();
            throw;
        }
    }

    private async Task<int> LockAsync(int cashId, CancellationToken ct) =>
        await _sp.LockCashSessionAsync(cashId, _current.UserId, _clock.UtcNow, ct)
        ?? throw new ConflictException("Debe tener abierta la caja para realizar operaciones (otro cajero podría estar usándola o su sesión de caja finalizó).");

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
