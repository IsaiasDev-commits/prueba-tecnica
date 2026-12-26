using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Cashes;
using InternetCash.Application.Dtos.Common;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

/// <summary>
/// Consulta de sesiones de caja y sus arqueos: la sesión en curso del cajero (antes de cerrar) y el historial para
/// gestores y administradores. Abrir y cerrar están en <see cref="CashAppService"/>.
/// </summary>
public class CashSessionAppService
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly IClock _clock;

    public CashSessionAppService(IAppDbContext db, ICurrentUser current, IClock clock)
    {
        _db = db;
        _current = current;
        _clock = clock;
    }

    /// <summary>Arqueo previo de la sesión abierta del cajero autenticado: lo que debería haber en la caja ahora.</summary>
    public async Task<CashSessionSummaryDto> CurrentAsync(CancellationToken ct = default) =>
        (await SummariesAsync(_db.CashSessions.Where(s => s.UserId == _current.UserId && s.EndDate == null), ct)).FirstOrDefault()
        ?? throw new NotFoundException("No tiene una caja abierta.");

    public async Task<CashSessionSummaryDto> GetAsync(int id, CancellationToken ct = default) =>
        (await SummariesAsync(_db.CashSessions.Where(s => s.CashSessionId == id), ct)).FirstOrDefault()
        ?? throw new NotFoundException("Sesión de caja no encontrada.");

    /// <summary>Historial de sesiones, de la más reciente a la más antigua.</summary>
    public async Task<PagedResult<CashSessionSummaryDto>> SearchAsync(CashSessionQuery query, CancellationToken ct = default)
    {
        var errors = new RuleErrors();
        Paging.Validate(errors, query.Page, query.PageSize);
        if (query.From > query.To) errors.Add("from", "La fecha inicial no puede ser posterior a la final.");
        if (query.Status is { } st && !CashSessionStatuses.All.Contains(st))
            errors.Add("status", $"Estado no válido. Valores: {string.Join(", ", CashSessionStatuses.All)}.");
        errors.ThrowIfAny();

        var sessions = _db.CashSessions.AsNoTracking();
        if (query.From is { } from)
        {
            var fromUtc = _clock.DayRangeUtc(from).From;
            sessions = sessions.Where(s => s.StartDate >= fromUtc);
        }
        if (query.To is { } to)
        {
            var toUtc = _clock.DayRangeUtc(to).To;
            sessions = sessions.Where(s => s.StartDate < toUtc);
        }
        if (query.CashId is { } cashId) sessions = sessions.Where(s => s.CashId == cashId);
        if (query.UserId is { } userId) sessions = sessions.Where(s => s.UserId == userId);
        sessions = query.Status switch
        {
            CashSessionStatuses.Open => sessions.Where(s => s.EndDate == null),
            CashSessionStatuses.Uncounted => sessions.Where(s => s.EndDate != null && s.DeclaredCash == null),
            CashSessionStatuses.Balanced => sessions.Where(s => s.DeclaredCash != null && s.DeclaredCash == s.ExpectedCash),
            CashSessionStatuses.Difference => sessions.Where(s => s.DeclaredCash != null && s.DeclaredCash != s.ExpectedCash),
            _ => sessions,
        };

        var ordered = sessions.OrderByDescending(s => s.StartDate).ThenByDescending(s => s.CashSessionId);
        var total = await ordered.CountAsync(ct);
        var items = await SummariesAsync(ordered.Skip((query.Page - 1) * query.PageSize).Take(query.PageSize), ct);
        return new PagedResult<CashSessionSummaryDto>(items, query.Page, query.PageSize, total);
    }

    /// <summary>Efectivo esperado en una sesión: fondo inicial más los cobros en efectivo no anulados.</summary>
    public async Task<decimal> ExpectedCashAsync(CashSession session, CancellationToken ct) =>
        session.OpeningAmount + (await _db.Payments
            .Where(p => p.CashSessionId == session.CashSessionId && p.MethodPaymentId == MethodPaymentIds.Cash)
            .SumAsync(p => (decimal?)p.Amount, ct) ?? 0m);

    /// <summary>Proyecta las sesiones (ya ordenadas y paginadas) y añade sus totales por forma de pago en una consulta.</summary>
    private async Task<List<CashSessionSummaryDto>> SummariesAsync(IQueryable<CashSession> sessions, CancellationToken ct)
    {
        var rows = await sessions.Select(s => new
        {
            s.CashSessionId,
            s.CashId,
            s.Cash!.CashDescription,
            s.UserId,
            s.User!.Username,
            s.User.FullName,
            s.StartDate,
            s.EndDate,
            s.OpeningAmount,
            s.ExpectedCash,
            s.DeclaredCash,
            s.CloseNote,
        })
            .ToListAsync(ct);
        if (rows.Count == 0) return [];

        var ids = rows.Select(r => r.CashSessionId).ToList();
        var totals = await _db.Payments.AsNoTracking()
            .Where(p => p.CashSessionId != null && ids.Contains(p.CashSessionId.Value))
            .GroupBy(p => new { SessionId = p.CashSessionId!.Value, p.MethodPaymentId, p.MethodPayment!.Description })
            .Select(g => new { g.Key.SessionId, g.Key.MethodPaymentId, g.Key.Description, Count = g.Count(), Amount = g.Sum(p => p.Amount) })
            .ToListAsync(ct);
        var bySession = totals.GroupBy(t => t.SessionId).ToDictionary(
            g => g.Key,
            g => g.OrderBy(t => t.MethodPaymentId).Select(t => new MethodTotalDto(t.MethodPaymentId, t.Description, t.Count, t.Amount)).ToList());

        return rows.Select(r =>
        {
            var byMethod = bySession.GetValueOrDefault(r.CashSessionId) ?? [];
            var cashIn = byMethod.Where(m => m.MethodPaymentId == MethodPaymentIds.Cash).Sum(m => m.Amount);
            var expected = r.ExpectedCash ?? r.OpeningAmount + cashIn;
            var status = r.EndDate is null ? CashSessionStatuses.Open
                : r.DeclaredCash is null ? CashSessionStatuses.Uncounted
                : r.DeclaredCash == r.ExpectedCash ? CashSessionStatuses.Balanced
                : CashSessionStatuses.Difference;
            return new CashSessionSummaryDto(
                r.CashSessionId, r.CashId, r.CashDescription, r.UserId, r.Username, r.FullName, r.StartDate, r.EndDate, status,
                r.OpeningAmount, expected, r.DeclaredCash, r.DeclaredCash - r.ExpectedCash, r.CloseNote,
                byMethod.Sum(m => m.Count), byMethod.Sum(m => m.Amount), byMethod);
        }).ToList();
    }
}
