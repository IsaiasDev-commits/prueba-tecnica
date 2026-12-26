using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Cashes;
using InternetCash.Application.Dtos.Reporting;
using InternetCash.Domain;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

/// <summary>Reportes de supervisión: resumen diario de ingresos.</summary>
public class ReportAppService
{
    /// <summary>Nombre del grupo de pagos que no tienen sesión de caja (registrados antes de existir las sesiones de caja).</summary>
    public const string WithoutCash = "Sin caja asociada";

    private readonly IAppDbContext _db;
    private readonly IClock _clock;

    public ReportAppService(IAppDbContext db, IClock clock)
    {
        _db = db;
        _clock = clock;
    }

    /// <summary>Resumen de ingresos de un día (hoy si no se indica). Cada agrupación se calcula en SQL.</summary>
    public async Task<DailyIncomeDto> DailyIncomeAsync(DateOnly? date, CancellationToken ct = default)
    {
        var day = date ?? _clock.Today;
        var (from, to) = _clock.DayRangeUtc(day);
        var payments = _db.Payments.AsNoTracking().Where(p => p.PaymentDate >= from && p.PaymentDate < to);

        var byCashRows = await payments
            .GroupBy(p => p.CashSession == null ? (int?)null : p.CashSession.CashId)
            .Select(g => new
            {
                CashId = g.Key,
                Count = g.Count(),
                Amount = g.Sum(p => p.Amount),
                CashAmount = g.Sum(p => p.MethodPaymentId == MethodPaymentIds.Cash ? p.Amount : 0m),
            })
            .ToListAsync(ct);
        var cashIds = byCashRows.Where(r => r.CashId != null).Select(r => r.CashId!.Value).ToList();
        // IgnoreQueryFilters: una caja eliminada después de cobrar sigue figurando con su nombre.
        var cashNames = await _db.Cashes.IgnoreQueryFilters().AsNoTracking().Where(c => cashIds.Contains(c.CashId))
            .ToDictionaryAsync(c => c.CashId, c => c.CashDescription, ct);
        var byCash = byCashRows
            .Select(r => new IncomeByCashDto(r.CashId, r.CashId is { } id ? cashNames.GetValueOrDefault(id, $"Caja {id}") : WithoutCash,
                r.Count, r.Amount, r.CashAmount))
            .OrderBy(r => r.CashId is null).ThenBy(r => r.CashDescription)
            .ToList();

        var byCashierRows = await payments
            .GroupBy(p => p.UserCashierId)
            .Select(g => new
            {
                UserId = g.Key,
                Count = g.Count(),
                Amount = g.Sum(p => p.Amount),
                CashAmount = g.Sum(p => p.MethodPaymentId == MethodPaymentIds.Cash ? p.Amount : 0m),
            })
            .ToListAsync(ct);
        var userIds = byCashierRows.Select(r => r.UserId).ToList();
        var users = await _db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => userIds.Contains(u.UserId))
            .ToDictionaryAsync(u => u.UserId, u => new { u.Username, u.FullName }, ct);
        var byCashier = byCashierRows
            .Select(r => new IncomeByCashierDto(r.UserId, users.GetValueOrDefault(r.UserId)?.Username ?? $"#{r.UserId}",
                users.GetValueOrDefault(r.UserId)?.FullName ?? "", r.Count, r.Amount, r.CashAmount))
            .OrderByDescending(r => r.Amount).ThenBy(r => r.Username)
            .ToList();

        var byMethod = await payments
            .GroupBy(p => new { p.MethodPaymentId, p.MethodPayment!.Description })
            .OrderBy(g => g.Key.MethodPaymentId)
            .Select(g => new MethodTotalDto(g.Key.MethodPaymentId, g.Key.Description, g.Count(), g.Sum(p => p.Amount)))
            .ToListAsync(ct);

        var voided = await _db.Payments.IgnoreQueryFilters().AsNoTracking()
            .Where(p => p.VoidedAt != null && p.PaymentDate >= from && p.PaymentDate < to)
            .GroupBy(_ => 1).Select(g => new { Count = g.Count(), Amount = g.Sum(p => p.Amount) })
            .FirstOrDefaultAsync(ct);

        return new DailyIncomeDto(day, byMethod.Sum(m => m.Count), byMethod.Sum(m => m.Amount), byCash, byCashier, byMethod,
            voided?.Count ?? 0, voided?.Amount ?? 0m);
    }
}
