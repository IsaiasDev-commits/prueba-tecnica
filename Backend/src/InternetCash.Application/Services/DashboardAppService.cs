using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Reporting;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

/// <summary>Indicadores del dashboard de administrador.</summary>
public class DashboardAppService
{
    private readonly IAppDbContext _db;
    private readonly IClock _clock;

    public DashboardAppService(IAppDbContext db, IClock clock)
    {
        _db = db;
        _clock = clock;
    }

    public async Task<UserIndicatorsDto> UsersAsync(CancellationToken ct = default)
    {
        var now = _clock.UtcNow;
        var activeSince = now.AddMinutes(-SecurityPolicy.CashSessionStaleMinutes);
        var (todayFrom, todayTo) = _clock.DayRangeUtc(_clock.Today);

        var users = _db.Users.IgnoreQueryFilters();
        var byStatus = await _db.Users.GroupBy(u => new { u.StatusId, u.Status!.Description })
            .Select(g => new CountItem(g.Key.StatusId, g.Key.Description, g.Count())).ToListAsync(ct);
        var byRole = await _db.Users.GroupBy(u => u.Rol!.RolName)
            .Select(g => new CountItem(g.Key, g.Key, g.Count())).ToListAsync(ct);

        var sessions = await _db.UserSessions.AsNoTracking()
            .Where(s => s.Active && s.LastActivity >= activeSince && !s.User!.IsDeleted)
            .OrderByDescending(s => s.LastActivity)
            .Select(s => new ActiveSessionDto(s.UserId, s.User!.Username, s.User.Rol!.RolName, s.StartDate, s.LastActivity))
            .ToListAsync(ct);

        var total = byStatus.Sum(s => s.Count);
        int Count(string status) => byStatus.FirstOrDefault(s => s.Key == status)?.Count ?? 0;
        var activeUsers = Count(UserStatuses.Active);
        var withSession = sessions.Select(s => s.UserId).Distinct().Count();

        return new UserIndicatorsDto(
            TotalUsers: total,
            ActiveSessions: withSession,
            WithoutSession: Math.Max(0, activeUsers - withSession),
            Blocked: Count(UserStatuses.Blocked),
            Pending: Count(UserStatuses.Pending),
            Inactive: Count(UserStatuses.Inactive),
            Active: activeUsers,
            Deleted: await users.CountAsync(u => u.IsDeleted, ct),
            LoginsToday: await _db.UserSessions.Where(s => s.StartDate >= todayFrom && s.StartDate < todayTo)
                .Select(s => s.UserId).Distinct().CountAsync(ct),
            ByStatus: byStatus,
            ByRole: byRole,
            Sessions: sessions);
    }

    public async Task<OperationIndicatorsDto> OperationsAsync(DateOnly? fromDate, DateOnly? toDate, CancellationToken ct = default)
    {
        var to = toDate ?? _clock.Today;
        var from = fromDate ?? to.AddDays(-30);
        if (from > to) throw new ValidationException("from", "La fecha inicial no puede ser mayor a la final.");
        var (fromUtc, toUtc) = _clock.RangeUtc(from, to);

        // Sin IgnoreQueryFilters: en EF Core se aplica a TODA la consulta que compone este IQueryable, lo que hacía
        // contar cajas y cajeros eliminados y pagos/contratos/atenciones anulados. Los turnos eliminados no se cuentan
        // (igual que en fn_turns_attended).
        var turns = _db.Turns.AsNoTracking().Where(t => t.TurnDate >= from && t.TurnDate <= to);

        var cashes = await CashIndicatorsAsync(turns, ct);
        var cashiers = await CashierIndicatorsAsync(turns, fromUtc, toUtc, ct);
        var managers = await ManagerIndicatorsAsync(turns, fromUtc, toUtc, ct);
        var byType = await turns.GroupBy(t => new { t.AttentionTypeId, t.AttentionType!.Description })
            .OrderBy(g => g.Key.AttentionTypeId) // sin orden explícito dependía del plan de ejecución (cambió al añadir índices)
            .Select(g => new CountItem(g.Key.AttentionTypeId, g.Key.Description, g.Count()))
            .ToListAsync(ct);
        var daily = await DailyActivityAsync(turns, from, to, fromUtc, toUtc, ct);

        return new OperationIndicatorsDto(from, to, cashes, cashiers, managers, byType, daily);
    }

    private async Task<List<CashIndicatorDto>> CashIndicatorsAsync(IQueryable<Turn> turns, CancellationToken ct)
    {
        // Una consulta agrupada por métrica en lugar de subconsultas correlacionadas por cada caja, cajero y gestor
        // (con 1500 cajeros eran 7500 subconsultas; medición en docs/evidence/phase6). Los resultados son los mismos.
        var turnsByCash = await turns.GroupBy(t => t.CashId)
            .Select(g => new
            {
                CashId = g.Key,
                Total = g.Count(),
                Attended = g.Count(t => t.StatusId == TurnStatuses.Attended),
                Open = g.Count(t => t.StatusId == TurnStatuses.Pending || t.StatusId == TurnStatuses.InAttention),
                Cancelled = g.Count(t => t.StatusId == TurnStatuses.Cancelled),
            })
            .ToDictionaryAsync(x => x.CashId, ct);
        return (await _db.Cashes.AsNoTracking().OrderBy(c => c.CashDescription)
                .Select(c => new
                {
                    c.CashId,
                    c.CashDescription,
                    c.Active,
                    Assigned = c.UserCashes.Count,
                    OpenBy = _db.CashSessions.Where(s => s.CashId == c.CashId && s.EndDate == null).Select(s => s.User!.Username).FirstOrDefault(),
                })
                .ToListAsync(ct))
            .Select(c =>
            {
                var t = turnsByCash.GetValueOrDefault(c.CashId);
                return new CashIndicatorDto(c.CashId, c.CashDescription, c.Active, c.Assigned, c.OpenBy,
                    t?.Total ?? 0, t?.Attended ?? 0, t?.Open ?? 0, t?.Cancelled ?? 0);
            })
            .ToList();
    }

    private async Task<List<CashierIndicatorDto>> CashierIndicatorsAsync(IQueryable<Turn> turns, DateTime fromUtc, DateTime toUtc,
        CancellationToken ct)
    {
        var attendedByCashier = await turns.Where(t => t.StatusId == TurnStatuses.Attended && t.UserCashierId != null)
            .GroupBy(t => t.UserCashierId!.Value).Select(g => new { UserId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.UserId, x => x.Count, ct);
        var attentionsByCashier = await _db.Attentions.AsNoTracking()
            .Where(a => a.AttentionDate >= fromUtc && a.AttentionDate < toUtc)
            .GroupBy(a => a.UserCashierId).Select(g => new { UserId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.UserId, x => x.Count, ct);
        var contractsByCreator = await _db.Contracts.AsNoTracking()
            .Where(k => k.CreationDate >= fromUtc && k.CreationDate < toUtc)
            .GroupBy(k => k.UserCreate).Select(g => new { UserId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.UserId, x => x.Count, ct);
        var paymentsByCashier = await _db.Payments.AsNoTracking()
            .Where(p => p.PaymentDate >= fromUtc && p.PaymentDate < toUtc)
            .GroupBy(p => p.UserCashierId).Select(g => new { UserId = g.Key, Count = g.Count(), Amount = g.Sum(p => p.Amount) })
            .ToDictionaryAsync(x => x.UserId, ct);
        return (await _db.Users.AsNoTracking().Where(u => u.RolId == Roles.CashierId).OrderBy(u => u.Username)
                .Select(u => new { u.UserId, u.Username }).ToListAsync(ct))
            .Select(u => new CashierIndicatorDto(
                u.UserId, u.Username,
                attendedByCashier.GetValueOrDefault(u.UserId),
                attentionsByCashier.GetValueOrDefault(u.UserId),
                contractsByCreator.GetValueOrDefault(u.UserId),
                paymentsByCashier.GetValueOrDefault(u.UserId)?.Count ?? 0,
                paymentsByCashier.GetValueOrDefault(u.UserId)?.Amount ?? 0))
            .ToList();
    }

    private async Task<List<ManagerIndicatorDto>> ManagerIndicatorsAsync(IQueryable<Turn> turns, DateTime fromUtc, DateTime toUtc,
        CancellationToken ct)
    {
        // Usuarios creados por cada gestor: incluye los rechazados (eliminados lógicamente); consulta independiente
        // para que IgnoreQueryFilters no afecte al resto de indicadores.
        var usersCreated = await _db.Users.IgnoreQueryFilters()
            .Where(x => x.UserCreate != null && x.CreationDate >= fromUtc && x.CreationDate < toUtc)
            .GroupBy(x => x.UserCreate!.Value)
            .Select(g => new { UserId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.UserId, x => x.Count, ct);
        var turnsByManager = await turns.GroupBy(t => t.UserGestorId)
            .Select(g => new { UserId = g.Key, Assigned = g.Count(), Attended = g.Count(t => t.StatusId == TurnStatuses.Attended) })
            .ToDictionaryAsync(x => x.UserId, ct);
        return (await _db.Users.AsNoTracking().Where(u => u.RolId == Roles.ManagerId).OrderBy(u => u.Username)
                .Select(u => new { u.UserId, u.Username }).ToListAsync(ct))
            .Select(m => new ManagerIndicatorDto(m.UserId, m.Username,
                turnsByManager.GetValueOrDefault(m.UserId)?.Assigned ?? 0,
                turnsByManager.GetValueOrDefault(m.UserId)?.Attended ?? 0,
                usersCreated.GetValueOrDefault(m.UserId)))
            .ToList();
    }

    private async Task<List<DailyActivityDto>> DailyActivityAsync(IQueryable<Turn> turns, DateOnly from, DateOnly to,
        DateTime fromUtc, DateTime toUtc, CancellationToken ct)
    {
        // Evolución diaria agregada en SQL: el navegador recibe solo los totales por día, no los turnos y pagos.
        var turnsByDay = await turns.GroupBy(t => t.TurnDate).Select(g => new { Day = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Day, x => x.Count, ct);
        // Día de negocio de un pago: su fecha UTC desplazada por el huso de la zona configurada (sin horario de verano,
        // como Ecuador; con horario de verano los pagos de la hora del cambio caerían en el día vecino).
        var offsetMinutes = (int)(fromUtc - from.ToDateTime(TimeOnly.MinValue)).TotalMinutes;
        var amountByDay = (await _db.Payments.AsNoTracking()
                .Where(p => p.PaymentDate >= fromUtc && p.PaymentDate < toUtc)
                .GroupBy(p => p.PaymentDate.AddMinutes(-offsetMinutes).Date)
                .Select(g => new { Day = g.Key, Amount = g.Sum(p => p.Amount) })
                .ToListAsync(ct))
            .ToDictionary(x => DateOnly.FromDateTime(x.Day), x => x.Amount);
        var daily = new List<DailyActivityDto>();
        for (var day = from; day <= to; day = day.AddDays(1))
            daily.Add(new DailyActivityDto(day, turnsByDay.GetValueOrDefault(day), amountByDay.GetValueOrDefault(day)));
        return daily;
    }
}
