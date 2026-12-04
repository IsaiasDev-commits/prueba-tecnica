using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos;
using InternetCash.Domain;
using InternetCash.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

/// <summary>Pantalla de bienvenida.</summary>
public class HomeAppService
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly IStoredProcedures _sp;
    private readonly IClock _clock;
    private readonly UserAppService _users;
    private readonly CashAppService _cashes;

    public HomeAppService(IAppDbContext db, ICurrentUser current, IStoredProcedures sp, IClock clock,
        UserAppService users, CashAppService cashes)
    {
        _db = db;
        _current = current;
        _sp = sp;
        _clock = clock;
        _users = users;
        _cashes = cashes;
    }

    public async Task<HomeSummaryDto> SummaryAsync(CancellationToken ct = default)
    {
        var user = await _db.Users.Where(u => u.UserId == _current.UserId).ToDto(_db).FirstOrDefaultAsync(ct)
                   ?? throw new NotFoundException("Usuario no encontrado.");
        var (from, to) = _clock.DayRangeUtc(_clock.Today);

        // Función SQL fn_turns_attended: total según rol (admin: todos; gestor: asignados por él; cajero: atendidos por él)
        var attended = await _sp.TurnsAttendedAsync(user.UserId, user.RolName, from, to, ct);
        var scope = user.RolName switch
        {
            Roles.Admin => "Total de turnos atendidos hoy en todas las cajas",
            Roles.Manager => "Turnos asignados por usted y atendidos hoy por los cajeros",
            _ => "Turnos atendidos por usted hoy"
        };

        IReadOnlyList<UserDto> pending = user.RolName is Roles.Admin or Roles.Manager
            ? await _users.PendingAsync(ct)
            : Array.Empty<UserDto>();
        IReadOnlyList<CashDto> cashes = user.RolName == Roles.Cashier
            ? await _cashes.MyCashesAsync(ct)
            : Array.Empty<CashDto>();

        return new HomeSummaryDto(user, attended, scope, pending, cashes);
    }
}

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

        var cashes = await _db.Cashes.AsNoTracking().OrderBy(c => c.CashDescription)
            .Select(c => new CashIndicatorDto(
                c.CashId, c.CashDescription, c.Active, c.UserCashes.Count,
                _db.CashSessions.Where(s => s.CashId == c.CashId && s.EndDate == null).Select(s => s.User!.Username).FirstOrDefault(),
                turns.Count(t => t.CashId == c.CashId),
                turns.Count(t => t.CashId == c.CashId && t.StatusId == TurnStatuses.Attended),
                turns.Count(t => t.CashId == c.CashId && (t.StatusId == TurnStatuses.Pending || t.StatusId == TurnStatuses.InAttention)),
                turns.Count(t => t.CashId == c.CashId && t.StatusId == TurnStatuses.Cancelled)))
            .ToListAsync(ct);

        var cashiers = await _db.Users.AsNoTracking().Where(u => u.RolId == Roles.CashierId).OrderBy(u => u.Username)
            .Select(u => new CashierIndicatorDto(
                u.UserId, u.Username,
                turns.Count(t => t.UserCashierId == u.UserId && t.StatusId == TurnStatuses.Attended),
                _db.Attentions.Count(a => a.UserCashierId == u.UserId && a.AttentionDate >= fromUtc && a.AttentionDate < toUtc),
                _db.Contracts.Count(k => k.UserCreate == u.UserId && k.CreationDate >= fromUtc && k.CreationDate < toUtc),
                _db.Payments.Count(p => p.UserCashierId == u.UserId && p.PaymentDate >= fromUtc && p.PaymentDate < toUtc),
                _db.Payments.Where(p => p.UserCashierId == u.UserId && p.PaymentDate >= fromUtc && p.PaymentDate < toUtc)
                    .Sum(p => (decimal?)p.Amount) ?? 0))
            .ToListAsync(ct);

        // Usuarios creados por cada gestor: incluye los rechazados (eliminados lógicamente); consulta independiente
        // para que IgnoreQueryFilters no afecte al resto de indicadores.
        var usersCreated = await _db.Users.IgnoreQueryFilters()
            .Where(x => x.UserCreate != null && x.CreationDate >= fromUtc && x.CreationDate < toUtc)
            .GroupBy(x => x.UserCreate!.Value)
            .Select(g => new { UserId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.UserId, x => x.Count, ct);

        var managers = (await _db.Users.AsNoTracking().Where(u => u.RolId == Roles.ManagerId).OrderBy(u => u.Username)
            .Select(u => new ManagerIndicatorDto(
                u.UserId, u.Username,
                turns.Count(t => t.UserGestorId == u.UserId),
                turns.Count(t => t.UserGestorId == u.UserId && t.StatusId == TurnStatuses.Attended),
                0))
            .ToListAsync(ct))
            .Select(m => m with { UsersCreated = usersCreated.GetValueOrDefault(m.UserId) })
            .ToList();

        var byType = await turns.GroupBy(t => new { t.AttentionTypeId, t.AttentionType!.Description })
            .Select(g => new CountItem(g.Key.AttentionTypeId, g.Key.Description, g.Count()))
            .ToListAsync(ct);

        return new OperationIndicatorsDto(from, to, cashes, cashiers, managers, byType);
    }
}
