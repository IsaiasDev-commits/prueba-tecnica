namespace InternetCash.Api.Infrastructure;

/// <summary>
/// Valores de la petición que se escriben en los logs (ruta, id de correlación). Se quitan los saltos de línea para que
/// un valor enviado por el cliente no pueda falsear entradas del log. Se aplica aunque el valor ya llegue codificado o
/// validado: así la protección no depende de lo que hizo el código anterior.
/// </summary>
public static class LogSanitizer
{
    public static string SingleLine(string? value) =>
        (value ?? string.Empty).Replace("\r", string.Empty).Replace("\n", string.Empty);
}
