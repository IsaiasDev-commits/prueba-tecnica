using System.Text.Json;
using InternetCash.Application.Abstractions;
using InternetCash.Domain.Exceptions;
using InternetCash.Infrastructure.Services;

namespace InternetCash.Api.Infrastructure;

/// <summary>Usuario autenticado obtenido de los claims del JWT.</summary>
public class CurrentUser : ICurrentUser
{
    private readonly IHttpContextAccessor _accessor;

    public CurrentUser(IHttpContextAccessor accessor) => _accessor = accessor;

    private System.Security.Claims.ClaimsPrincipal? Principal => _accessor.HttpContext?.User;

    public int UserId => int.TryParse(Principal?.FindFirst(AppClaims.UserId)?.Value, out var id)
        ? id
        : throw new UnauthorizedException("Usuario no autenticado.");

    public string Role => Principal?.FindFirst(AppClaims.Role)?.Value ?? string.Empty;

    public Guid SessionId => Guid.TryParse(Principal?.FindFirst(AppClaims.SessionId)?.Value, out var id) ? id : Guid.Empty;

    public string? IpAddress => _accessor.HttpContext?.Connection.RemoteIpAddress?.ToString();

    public bool IsInRole(string role) => string.Equals(Role, role, StringComparison.OrdinalIgnoreCase);
}

/// <summary>Traduce las excepciones de la aplicación a respuestas HTTP uniformes.</summary>
public class ExceptionHandlingMiddleware
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly RequestDelegate _next;
    private readonly ILogger<ExceptionHandlingMiddleware> _logger;

    public ExceptionHandlingMiddleware(RequestDelegate next, ILogger<ExceptionHandlingMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await _next(context);
        }
        catch (Exception ex) when (!context.Response.HasStarted)
        {
            var (status, message, errors) = ex switch
            {
                ValidationException v => (StatusCodes.Status400BadRequest, v.Message, v.Errors),
                BusinessRuleException => (StatusCodes.Status400BadRequest, ex.Message, null),
                NotFoundException => (StatusCodes.Status404NotFound, ex.Message, null),
                ConflictException => (StatusCodes.Status409Conflict, ex.Message, null),
                ForbiddenException => (StatusCodes.Status403Forbidden, ex.Message, null),
                UnauthorizedException => (StatusCodes.Status401Unauthorized, ex.Message, null),
                OperationCanceledException => (499, "La solicitud fue cancelada.", null),
                Microsoft.EntityFrameworkCore.DbUpdateConcurrencyException => (StatusCodes.Status409Conflict,
                    "El registro fue modificado por otra operación. Actualice e intente nuevamente.", null),
                _ => (StatusCodes.Status500InternalServerError, "Ocurrió un error inesperado. Intente nuevamente.",
                    (IReadOnlyDictionary<string, string[]>?)null)
            };
            if (status == StatusCodes.Status500InternalServerError)
                _logger.LogError(ex, "Error no controlado en {Method} {Path}", context.Request.Method, context.Request.Path);

            context.Response.StatusCode = status;
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsync(JsonSerializer.Serialize(new ApiError(status, message, errors), Json));
        }
    }
}

public record ApiError(int Status, string Message, IReadOnlyDictionary<string, string[]>? Errors);
