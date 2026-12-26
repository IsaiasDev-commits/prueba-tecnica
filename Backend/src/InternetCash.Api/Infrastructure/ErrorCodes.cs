namespace InternetCash.Api.Infrastructure;

/// <summary>
/// Códigos de error estables de la API (extensión <c>code</c> de Problem Details). El cliente decide por el código;
/// el texto de <c>detail</c> es para mostrar y puede cambiar.
/// </summary>
public static class ErrorCodes
{
    public const string ValidationFailed = "validation_failed";
    public const string BusinessRule = "business_rule_violated";
    public const string NotFound = "not_found";
    public const string Conflict = "conflict";
    public const string IdempotencyKeyReused = "idempotency_key_reused";
    public const string Forbidden = "forbidden";
    public const string Unauthorized = "unauthorized";
    public const string RequestCancelled = "request_cancelled";
    public const string PayloadTooLarge = "payload_too_large";
    public const string TooManyRequests = "too_many_requests";
    public const string InternalError = "internal_error";
    /// <summary>Fallo transitorio sin cambios aplicados (víctima de interbloqueo): se puede reintentar.</summary>
    public const string TransientFailure = "transient_failure";

    /// <summary>Título en español por estado HTTP (el detalle concreto va en <c>detail</c>).</summary>
    public static string TitleFor(int status) => status switch
    {
        StatusCodes.Status400BadRequest => "Solicitud inválida",
        StatusCodes.Status401Unauthorized => "No autenticado",
        StatusCodes.Status403Forbidden => "Acceso denegado",
        StatusCodes.Status404NotFound => "No encontrado",
        StatusCodes.Status409Conflict => "Conflicto",
        StatusCodes.Status413PayloadTooLarge => "Archivo demasiado grande",
        StatusCodes.Status429TooManyRequests => "Demasiadas solicitudes",
        499 => "Solicitud cancelada",
        StatusCodes.Status503ServiceUnavailable => "Servicio no disponible temporalmente",
        _ => status >= 500 ? "Error interno" : "Error",
    };

    /// <summary>Código por defecto para respuestas de error sin excepción (401/403 del pipeline, 404 de ruta…).</summary>
    public static string ForStatus(int status) => status switch
    {
        StatusCodes.Status400BadRequest => ValidationFailed,
        StatusCodes.Status401Unauthorized => Unauthorized,
        StatusCodes.Status403Forbidden => Forbidden,
        StatusCodes.Status404NotFound => NotFound,
        StatusCodes.Status409Conflict => Conflict,
        StatusCodes.Status413PayloadTooLarge => PayloadTooLarge,
        StatusCodes.Status429TooManyRequests => TooManyRequests,
        StatusCodes.Status503ServiceUnavailable => TransientFailure,
        _ => status >= 500 ? InternalError : "error",
    };
}
