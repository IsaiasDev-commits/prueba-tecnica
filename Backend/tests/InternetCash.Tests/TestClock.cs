using InternetCash.Application.Abstractions;

namespace InternetCash.Tests;

public class TestClock : IClock
{
    public DateTime UtcNow { get; set; } = new(2026, 12, 3, 15, 0, 0, DateTimeKind.Utc);
    public DateOnly Today => DateOnly.FromDateTime(UtcNow);
    public (DateTime From, DateTime To) DayRangeUtc(DateOnly day) => RangeUtc(day, day);
    public DateTime ToLocal(DateTime utc) => utc;
    public (DateTime From, DateTime To) RangeUtc(DateOnly from, DateOnly to) =>
        (from.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc), to.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc));
}
