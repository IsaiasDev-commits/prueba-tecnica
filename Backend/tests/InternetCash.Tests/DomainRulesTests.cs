using InternetCash.Domain.Rules;
using InternetCash.Domain.ValueObjects;

namespace InternetCash.Tests;

public class DomainRulesTests
{
    [Theory]
    [InlineData("usuario01", true)]
    [InlineData("abc12345", true)]
    [InlineData("a1234567890123456789", true)]   // 20 caracteres
    [InlineData("abc1234", false)]               // 7 caracteres
    [InlineData("a12345678901234567890", false)] // 21 caracteres
    [InlineData("usuariosinnum", false)]         // sin número
    [InlineData("12345678", false)]              // sin letras
    [InlineData("usuario_01", false)]            // caracter especial
    [InlineData("usuario 01", false)]            // espacio
    [InlineData("", false)]
    public void Username_rules(string username, bool valid) =>
        Assert.Equal(valid, UserRules.ValidateUsername(username) is null);

    [Theory]
    [InlineData("Password1", true)]
    [InlineData("ABCDEFG1", true)]
    [InlineData("password1", false)]   // sin mayúscula
    [InlineData("Password", false)]    // sin número
    [InlineData("Pass1", false)]       // < 8
    [InlineData("Password1234567890123456789012", true)]  // 30
    [InlineData("Password12345678901234567890123", false)] // 31
    public void Password_rules(string password, bool valid) =>
        Assert.Equal(valid, UserRules.ValidatePassword(password) is null);

    [Theory]
    [InlineData("0912345678", true)]
    [InlineData("0912345678001", true)]
    [InlineData("091234567", false)]      // 9 dígitos
    [InlineData("09123456780012", false)] // 14 dígitos
    [InlineData("09123A5678", false)]
    public void Identification_rules(string identification, bool valid) =>
        Assert.Equal(valid, ClientRules.ValidateIdentification(identification) is null);

    [Theory]
    [InlineData("0991234567", true)]
    [InlineData("0991234567123", true)]
    [InlineData("0891234567", false)]  // no inicia con 09
    [InlineData("099123456", false)]   // 9 dígitos
    [InlineData("09912345a7", false)]
    public void Phone_rules(string phone, bool valid) =>
        Assert.Equal(valid, ClientRules.ValidatePhone(phone) is null);

    [Theory]
    [InlineData("Av. Principal 123 y Secundaria", true)]
    [InlineData("Calle corta", false)]
    public void Address_rules(string address, bool valid) =>
        Assert.Equal(valid, ClientRules.ValidateAddress(address, "La dirección") is null);

    [Fact]
    public void Address_max_100() =>
        Assert.NotNull(ClientRules.ValidateAddress(new string('a', 101), "La dirección"));

    [Theory]
    [InlineData("AC0001", true)]
    [InlineData("PS9999", true)]
    [InlineData("ac0001", false)]
    [InlineData("A00001", false)]
    [InlineData("AC001", false)]
    [InlineData("AC00011", false)]
    public void Turn_description_rules(string description, bool valid) =>
        Assert.Equal(valid, TurnCode.TryParse(description, out _));

    [Fact]
    public void Turn_description_is_built_from_attention_type()
    {
        Assert.Equal("AC0001", TurnCode.Create("AC", 1).ToString());
        Assert.Equal("PS0123", TurnCode.Create("PS", 123).ToString());
        Assert.Throws<ArgumentOutOfRangeException>(() => TurnCode.Create("PS", 10000));
    }
}
