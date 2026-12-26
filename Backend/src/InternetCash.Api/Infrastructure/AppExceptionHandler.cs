using InternetCash.Domain.Exceptions;
using InternetCash.Infrastructure.Persistence;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Api.Infrastructure;

/// <summary>
/// Traduce las excepciones a Problem Details (RFC 9457). Los mensajes de negocio se devuelven en <c>detail</c>;
/// un error inesperado nunca expone el mensaje ni la traza de la excepción, solo el id de correlación para buscarla
/// en los logs.
/// </summary>
public sealed class AppExceptionHandler(IProblemDetailsService problemDetails, ILogger<AppExceptionHandler> logger) : IExceptionHandler
{
    /// <summary>Estado HTTP y código estable de cada excepción conocida. Una excepción nueva se registra aquí.</summary>
    private static readonly (Type Type, int Status, string Code)[] Mappings =
    [
        (typeof(ValidationException), StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed),
        (typeof(FileTooLargeException), StatusCodes.Status413PayloadTooLarge, ErrorCodes.PayloadTooLarge),
        (typeof(BusinessRuleException), StatusCodes.Status400BadRequest, ErrorCodes.BusinessRule),
        (typeof(NotFoundException), StatusCodes.Status404NotFound, ErrorCodes.NotFound),
        (typeof(IdempotencyConflictException), StatusCodes.Status409Conflict, ErrorCodes.IdempotencyKeyReused),
        (typeof(ConflictException), StatusCodes.Status409Conflict, ErrorCodes.Conflict),
        (typeof(DbUpdateConcurrencyException), StatusCodes.Status409Conflict, ErrorCodes.Conflict),
        (typeof(ForbiddenException), StatusCodes.Status403Forbidden, ErrorCodes.Forbidden),
        (typeof(UnauthorizedException), StatusCodes.Status401Unauthorized, ErrorCodes.Unauthorized),
        (typeof(OperationCanceledException), 499, ErrorCodes.RequestCancelled),
    ];

    public const string ConcurrencyMessage = "El registro fue modificado por otra operación. Actualice e intente nuevamente.";
    public const string UnexpectedMessage = "Ocurrió un error inesperado. Intente nuevamente.";
    public const string DeadlockMessage = "La operación coincidió con otra y se canceló sin aplicar cambios. Intente nuevamente.";

    public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception, CancellationToken ct)
    {
        var (_, status, code) = Mappings.FirstOrDefault(m => m.Type.IsInstanceOfType(exception));
        var deadlock = status == 0 && SqlServerErrors.IsDeadlock(exception);
        if (deadlock)
        {
            // SQL Server revirtió la transacción completa, así que reintentar es seguro para el cliente (lecturas y pagos
            // con Idempotency-Key). La API no reintenta sola: rehacer una petición con validaciones previas y transacción
            // propia no es seguro en general (ADR 0007).
            (status, code) = (StatusCodes.Status503ServiceUnavailable, ErrorCodes.TransientFailure);
            context.Response.Headers.RetryAfter = "1";
            // Ruta codificada (ToUriComponent) y sin saltos de línea (LogSanitizer): no puede falsear líneas del log.
            logger.LogWarning(exception, "Interbloqueo (SQL 1205) en {Method} {Path}", context.Request.Method, LogSanitizer.SingleLine(context.Request.Path.ToUriComponent()));
        }
        else if (status == 0)
        {
            (status, code) = (StatusCodes.Status500InternalServerError, ErrorCodes.InternalError);
            logger.LogError(exception, "Error no controlado en {Method} {Path}", context.Request.Method, LogSanitizer.SingleLine(context.Request.Path.ToUriComponent()));
        }

        var detail = exception switch
        {
            AppException => exception.Message,
            DbUpdateConcurrencyException => ConcurrencyMessage,
            OperationCanceledException => "La solicitud fue cancelada.",
            _ when deadlock => DeadlockMessage,
            _ => UnexpectedMessage,
        };

        var problem = new ProblemDetails { Status = status, Detail = detail };
        problem.Extensions["code"] = code;
        if (exception is ValidationException validation) problem.Extensions["errors"] = validation.Errors;

        context.Response.StatusCode = status;
        return await problemDetails.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = context,
            ProblemDetails = problem,
            Exception = exception,
        });
    }
}
