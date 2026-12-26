using InternetCash.Application.Abstractions;
using Microsoft.Extensions.Options;

namespace InternetCash.Infrastructure.Services.Time;

public class BusinessClock : IClock
{
    private readonly TimeZoneInfo _zone;

    public BusinessClock(IOptions<AppOptions> options)
    {
        // Sin respaldo silencioso: una zona mal escrita desplazaría el día de negocio de todos los cierres y filtros.
        if (!TimeZoneInfo.TryFindSystemTimeZoneById(options.Value.TimeZone, out var zone))
            throw new InvalidOperationException($"La zona horaria '{options.Value.TimeZone}' (App:TimeZone) no existe en este sistema.");
        _zone = zone;
    }

    public DateTime UtcNow => DateTime.UtcNow;

    public DateOnly Today => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, _zone));

    public (DateTime From, DateTime To) DayRangeUtc(DateOnly day) => RangeUtc(day, day);

    public DateTime ToLocal(DateTime utc) => TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), _zone);

    public (DateTime From, DateTime To) RangeUtc(DateOnly from, DateOnly to)
    {
        var start = TimeZoneInfo.ConvertTimeToUtc(from.ToDateTime(TimeOnly.MinValue), _zone);
        var end = TimeZoneInfo.ConvertTimeToUtc(to.AddDays(1).ToDateTime(TimeOnly.MinValue), _zone);
        return (start, end);
    }
}
