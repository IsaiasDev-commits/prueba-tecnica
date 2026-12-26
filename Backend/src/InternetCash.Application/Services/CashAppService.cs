using System.Text.Json;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Cashes;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

public class CashAppService
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly IStoredProcedures _sp;
    private readonly IClock _clock;
    private readonly CashSessionAppService _sessions;

    public CashAppService(IAppDbContext db, ICurrentUser current, IStoredProcedures sp, IClock clock, CashSessionAppService sessions)
    {
        _db = db;
        _current = current;
        _sp = sp;
        _clock = clock;
        _sessions = sessions;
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

        await using (var tx = await _db.BeginTransactionAsync(ct))
        {
            await _sp.AssignUserToCashAsync(cashId, userId, _current.UserId, ct);
            _db.AuditLogs.Add(AuditLog.Event(AuditActions.AssignCashier, nameof(Cash), cashId, JsonSerializer.Serialize(new { userId })));
            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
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

    /// <summary>
    /// El cajero abre la caja en exclusiva con un fondo inicial (0 si no se indica). Falla con 409 si otro cajero la
    /// está usando. Si ya la tenía abierta se reutiliza la sesión y su fondo no cambia.
    /// </summary>
    public async Task<CashSessionDto> OpenSessionAsync(int cashId, decimal? openingAmount = null, CancellationToken ct = default)
    {
        var opening = CashSession.ValidateOpeningAmount(openingAmount);
        int sessionId;
        await using (var tx = await _db.BeginTransactionAsync(ct))
        {
            // El fondo solo se fija en una sesión nueva: reabrir la propia sesión (p. ej. tras recargar) no lo cambia.
            // Se asigna aquí y no en sp_open_cash_session porque las migraciones anteriores reaplican el script
            // vigente de procedimientos, que no puede referirse a columnas que aún no existen en ese punto.
            var reopening = await _db.CashSessions.AnyAsync(s => s.CashId == cashId && s.UserId == _current.UserId && s.EndDate == null, ct);
            sessionId = await _sp.OpenCashSessionAsync(cashId, _current.UserId, SecurityPolicy.CashSessionStaleMinutes, ct);
            if (!reopening)
            {
                var session = await _db.CashSessions.FirstAsync(s => s.CashSessionId == sessionId, ct);
                session.OpeningAmount = opening;
            }
            _db.AuditLogs.Add(AuditLog.Event(AuditActions.OpenCash, nameof(CashSession), sessionId,
                JsonSerializer.Serialize(new { cashId, openingAmount = opening })));
            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        return await _db.CashSessions.Where(s => s.CashSessionId == sessionId)
            .Select(s => new CashSessionDto(s.CashSessionId, s.CashId, s.Cash!.CashDescription, s.UserId, s.StartDate, s.OpeningAmount))
            .FirstAsync(ct);
    }

    /// <summary>
    /// Cierre con arqueo. Se bloquea la sesión (como cualquier operación de caja) antes de sumar los cobros: un pago en
    /// curso termina antes y entra en el arqueo, y ninguno puede registrarse después del cálculo.
    /// </summary>
    public async Task<CashSessionSummaryDto> CloseSessionAsync(int cashId, CloseCashRequest request, CancellationToken ct = default)
    {
        int sessionId;
        await using (var tx = await _db.BeginTransactionAsync(ct))
        {
            sessionId = await _sp.LockCashSessionAsync(cashId, _current.UserId, _clock.UtcNow, ct)
                        ?? throw new NotFoundException("No tiene una sesión abierta en esta caja.");
            if (await _db.Turns.AnyAsync(t => t.CashId == cashId && t.UserCashierId == _current.UserId && t.StatusId == TurnStatuses.InAttention, ct))
                throw new BusinessRuleException("Finalice el turno en atención antes de cerrar la caja.");
            var session = await _db.CashSessions.FirstAsync(s => s.CashSessionId == sessionId, ct);
            session.CloseWithCount(await _sessions.ExpectedCashAsync(session, ct), request.DeclaredCash, request.Note, _clock.UtcNow);
            _db.AuditLogs.Add(AuditLog.Event(AuditActions.CloseCash, nameof(CashSession), sessionId, JsonSerializer.Serialize(new
            {
                cashId,
                expectedCash = session.ExpectedCash,
                declaredCash = session.DeclaredCash,
                difference = session.Difference,
            })));
            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        return await _sessions.GetAsync(sessionId, ct);
    }

    public async Task<CashSessionDto?> MySessionAsync(CancellationToken ct = default) =>
        await _db.CashSessions.Where(s => s.UserId == _current.UserId && s.EndDate == null)
            .Select(s => new CashSessionDto(s.CashSessionId, s.CashId, s.Cash!.CashDescription, s.UserId, s.StartDate, s.OpeningAmount))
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
        errors.AddIf("cashDescription", CommonRules.ValidateRequired(request.CashDescription, "La descripción", FieldLengths.Cashes.Description));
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
