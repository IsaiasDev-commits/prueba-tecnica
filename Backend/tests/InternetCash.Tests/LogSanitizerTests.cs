using InternetCash.Api.Infrastructure;

namespace InternetCash.Tests;

/// <summary>
/// Los valores de la petición que llegan a los logs (ruta, id de correlación) quedan en una sola línea: un salto de línea
/// enviado por el cliente no puede inventar una entrada nueva en el log.
/// </summary>
public class LogSanitizerTests
{
    [Theory]
    [InlineData("/api/cash\r\n2026-01-01 [WRN] falso", "/api/cash2026-01-01 [WRN] falso")]
    [InlineData("/api/a\nb\rc", "/api/abc")]
    [InlineData("abc-123_X.y", "abc-123_X.y")]
    [InlineData("", "")]
    [InlineData(null, "")]
    public void Removes_line_breaks_and_keeps_the_rest(string? input, string expected) =>
        Assert.Equal(expected, LogSanitizer.SingleLine(input));
}
