using InternetCash.Infrastructure.Services.Email;

namespace InternetCash.Tests;

public class EmailMaskingTests
{
    [Theory]
    [InlineData("admin@internetcash.local", "a***@internetcash.local")]
    [InlineData("x@y.co", "x***@y.co")]
    [InlineData("sin-arroba", "***")]
    [InlineData("@dominio.com", "***")]
    public void Recipients_are_masked_in_logs(string email, string expected) =>
        Assert.Equal(expected, EmailAddressMasking.Mask(email));
}
