using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Cashes;
using InternetCash.Application.Dtos.Reporting;
using InternetCash.Application.Dtos.Users;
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
