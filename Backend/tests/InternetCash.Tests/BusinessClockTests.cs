using InternetCash.Application.Abstractions;
using InternetCash.Infrastructure.Services.Time;
using Microsoft.Extensions.Options;

namespace InternetCash.Tests;

public class BusinessClockTests
{
    [Fact]
    public void Business_day_range_uses_the_configured_zone()
    {
        var clock = new BusinessClock(Options.Create(new AppOptions { TimeZone = "America/Guayaquil" }));

        var (start, end) = clock.RangeUtc(new DateOnly(2026, 3, 10), new DateOnly(2026, 3, 10));

        Assert.Equal(new DateTime(2026, 3, 10, 5, 0, 0), start);
        Assert.Equal(new DateTime(2026, 3, 11, 5, 0, 0), end);
    }

    [Fact]
    public void Unknown_zone_fails_at_construction_instead_of_guessing_an_offset()
    {
        var ex = Assert.Throws<InvalidOperationException>(() =>
            new BusinessClock(Options.Create(new AppOptions { TimeZone = "America/Guayaqil" })));

        Assert.Contains("App:TimeZone", ex.Message);
    }
}
