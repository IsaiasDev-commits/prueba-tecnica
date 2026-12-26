using System.Text.RegularExpressions;

namespace InternetCash.Api.Infrastructure;

/// <summary>
/// Id de correlación por petición: se toma de <c>X-Correlation-Id</c> o <c>X-Request-Id</c> (el frontend envía este
/// último) si tiene un formato seguro; si no, se usa el identificador de la petición. Se devuelve en la respuesta, se
/// añade a todos los logs de la petición y a los Problem Details.
/// </summary>
public static partial class CorrelationId
{
    public const string Header = "X-Correlation-Id";
    public const string RequestIdHeader = "X-Request-Id";

    /// <summary>Solo letras, dígitos, guiones, puntos y guiones bajos: evita inyección en logs y cabeceras.</summary>
    [GeneratedRegex("^[A-Za-z0-9._-]{1,64}$")]
    private static partial Regex SafeFormat();

    public static bool IsSafe(string? value) => value is not null && SafeFormat().IsMatch(value);

    public static string Get(HttpContext context) =>
        context.Items.TryGetValue(Header, out var value) && value is string id ? id : context.TraceIdentifier;

    public static IApplicationBuilder UseCorrelationId(this IApplicationBuilder app) => app.Use(async (context, next) =>
    {
        var incoming = context.Request.Headers[Header].FirstOrDefault() ?? context.Request.Headers[RequestIdHeader].FirstOrDefault();
        var id = IsSafe(incoming) ? incoming! : context.TraceIdentifier;
        context.Items[Header] = id;
        // En OnStarting: el manejador de excepciones limpia las cabeceras antes de escribir el error.
        context.Response.OnStarting(() =>
        {
            context.Response.Headers[Header] = id;
            return Task.CompletedTask;
        });

        // El id ya cumple SafeFormat; LogSanitizer lo garantiza también en el punto donde entra al log.
        var logger = context.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("InternetCash.Request");
        using (logger.BeginScope("CorrelationId:{CorrelationId}", LogSanitizer.SingleLine(id)))
            await next();
    });
}
