using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;

namespace InternetCash.Tests;

/// <summary>Reglas del arqueo de caja (fase 8), sin base de datos.</summary>
public class CashSessionTests
{
    private static readonly DateTime Now = new(2026, 12, 15, 18, 0, 0, DateTimeKind.Utc);

    private static CashSession Open(decimal opening = 0) => new() { CashId = 1, UserId = 1, StartDate = Now.AddHours(-8), OpeningAmount = opening };

    [Fact]
    public void A_matching_count_closes_without_note()
    {
        var s = Open(20);
        s.CloseWithCount(45.50m, 45.50m, "  ", Now);

        Assert.False(s.IsOpen);
        Assert.Equal(Now, s.EndDate);
        Assert.Equal(0m, s.Difference);
        Assert.Null(s.CloseNote);
    }

    [Theory]
    [InlineData(40, -5.50)]
    [InlineData(50, 4.50)]
    public void A_difference_is_declared_minus_expected_and_needs_a_note(decimal declared, decimal difference)
    {
        var withoutNote = Open();
        var ex = Assert.Throws<ValidationException>(() => withoutNote.CloseWithCount(45.50m, declared, null, Now));
        Assert.Contains("note", ex.Errors.Keys);
        Assert.True(withoutNote.IsOpen);

        var s = Open();
        s.CloseWithCount(45.50m, declared, " Conteo revisado con el supervisor ", Now);
        Assert.Equal(difference, s.Difference);
        Assert.Equal("Conteo revisado con el supervisor", s.CloseNote);
    }

    [Fact]
    public void The_declared_amount_is_required_non_negative_and_rounded_to_cents()
    {
        Assert.Throws<ValidationException>(() => Open().CloseWithCount(0, null, "x", Now));
        Assert.Throws<ValidationException>(() => Open().CloseWithCount(0, -0.01m, "x", Now));

        var s = Open();
        s.CloseWithCount(10m, 10.004m, null, Now); // 10,004 se guarda como 10,00: no es diferencia
        Assert.Equal(10m, s.DeclaredCash);
    }

    [Fact]
    public void The_note_has_a_maximum_length_and_a_closed_session_cannot_be_counted_again()
    {
        Assert.Throws<ValidationException>(() => Open().CloseWithCount(0, 1, new string('x', 501), Now));

        var s = Open();
        s.CloseWithCount(0, 0, null, Now);
        Assert.Throws<ConflictException>(() => s.CloseWithCount(0, 0, null, Now));
    }

    [Fact]
    public void Releasing_closes_without_count_and_keeps_an_earlier_end_date()
    {
        var s = Open();
        s.Release(Now);
        s.Release(Now.AddHours(1));

        Assert.Equal(Now, s.EndDate);
        Assert.Null(s.DeclaredCash);
        Assert.Null(s.Difference);
    }

    [Theory]
    [InlineData(null, 0)]
    [InlineData(25.555, 25.56)]
    public void The_opening_amount_defaults_to_zero_and_is_rounded(double? input, double expected) =>
        Assert.Equal((decimal)expected, CashSession.ValidateOpeningAmount((decimal?)input));

    [Fact]
    public void A_negative_opening_amount_is_rejected() =>
        Assert.Throws<ValidationException>(() => CashSession.ValidateOpeningAmount(-1));
}
