using InternetCash.Domain;
using InternetCash.Domain.ValueObjects;

namespace InternetCash.Tests;

public class ValueObjectTests
{
    [Theory]
    [InlineData("20", true, "20.00")]
    [InlineData("0.004", false, "0.00")]   // se redondea a 0.00: no es positivo
    [InlineData("0.005", false, "0.00")]   // redondeo al par (como en v1)
    [InlineData("0.015", true, "0.02")]
    [InlineData("99999999.004", true, "99999999.00")]
    [InlineData("99999999.006", false, "99999999.01")]
    [InlineData("-1", false, "-1.00")]
    public void Money_is_validated_after_rounding_to_the_stored_scale(string value, bool valid, string stored)
    {
        Assert.Equal(valid, Money.TryCreatePositive(decimal.Parse(value, System.Globalization.CultureInfo.InvariantCulture), out var money));
        Assert.Equal(stored, money.ToString());
    }

    [Fact]
    public void Email_is_trimmed_and_validated_with_the_existing_messages()
    {
        Assert.True(EmailAddress.TryCreate("  ana@correo.com ", FieldLengths.Users.Email, out var email, out _));
        Assert.Equal("ana@correo.com", email.Value);
        Assert.False(EmailAddress.TryCreate("ana@", FieldLengths.Users.Email, out _, out var error));
        Assert.Equal("El correo no tiene un formato válido.", error);
        Assert.False(EmailAddress.TryCreate(new string('a', 95) + "@x.com", FieldLengths.Users.Email, out _, out error));
        Assert.Equal("El correo no puede superar 100 caracteres.", error);
        EmailAddress.TryCreate("a@b.co", 100, out var a, out _);
        EmailAddress.TryCreate(" a@b.co", 100, out var b, out _);
        Assert.Equal(a, b); // igualdad por valor tras normalizar
    }

    [Theory]
    [InlineData("0102030405", true)]
    [InlineData(" 0102030405001 ", true)]
    [InlineData("010203040", false)]
    [InlineData("01020304050011", false)]
    [InlineData("01020304OS", false)]
    public void Identification_has_10_to_13_digits(string raw, bool valid) =>
        Assert.Equal(valid, Identification.TryCreate(raw, out _, out _));

    [Fact]
    public void Turn_code_round_trips_and_rejects_sequence_zero()
    {
        var code = TurnCode.Create("AC", 7);
        Assert.Equal("AC0007", code.ToString());
        Assert.True(TurnCode.TryParse("PS0123", out var parsed));
        Assert.Equal(("PS", 123), (parsed.Prefix, parsed.Sequence));
        Assert.False(TurnCode.TryParse("AC0000", out _));
        Assert.Throws<ArgumentException>(() => TurnCode.Create("ac", 1));
    }
}
