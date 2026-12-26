using InternetCash.Application.Abstractions;
using InternetCash.Domain;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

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
        foreach (var cs in open) cs.Release(now); // sin arqueo: queda como «sin arqueo» en el historial
        await _db.SaveChangesAsync(ct);

        // 2) Luego los turnos, leídos después de obtener el bloqueo (ven el estado ya confirmado).
        foreach (var t in await _db.Turns.Where(t => t.UserCashierId == userId && t.StatusId == TurnStatuses.InAttention).ToListAsync(ct))
            t.ReturnToQueue();
        await _db.SaveChangesAsync(ct);
    }
}
