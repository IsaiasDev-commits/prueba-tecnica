using System.Globalization;
using System.Threading.RateLimiting;
using InternetCash.Infrastructure.Services.Security;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace InternetCash.Api.Infrastructure;

/// <summary>Políticas de limitación de peticiones por IP.</summary>
public static class RateLimitPolicies
{
    public const string Login = "login";
    public const string PasswordRecovery = "password-recovery";
    public const string Refresh = "refresh";
    public const string BulkUpload = "bulk-upload";

    public static IServiceCollection AddAppRateLimiting(this IServiceCollection services, IConfiguration configuration)
    {
        var options = configuration.GetSection(RateLimitOptions.Section).Get<RateLimitOptions>() ?? new RateLimitOptions();

        return services.AddRateLimiter(limiter =>
        {
            limiter.AddPolicy(Login, ctx => ByIp(ctx, Login, options.Login));
            limiter.AddPolicy(PasswordRecovery, ctx => ByIp(ctx, PasswordRecovery, options.PasswordRecovery));
            limiter.AddPolicy(Refresh, ctx => ByIp(ctx, Refresh, options.Refresh));
            limiter.AddPolicy(BulkUpload, ctx => FixedWindow($"{BulkUpload}:user:{ctx.User.FindFirst(AppClaims.UserId)?.Value ?? ClientIp(ctx)}", options.BulkUpload));
            limiter.OnRejected = WriteTooManyRequestsAsync;
        });
    }

    /// <summary>IP del cliente; detrás de nginx la fija <c>UseForwardedHeaders</c> a partir de proxies de confianza.</summary>
    private static string ClientIp(HttpContext context) => context.Connection.RemoteIpAddress?.ToString() ?? "desconocida";

    private static RateLimitPartition<string> ByIp(HttpContext context, string policy, RateLimitRule rule) =>
        FixedWindow($"{policy}:ip:{ClientIp(context)}", rule);

    private static RateLimitPartition<string> FixedWindow(string key, RateLimitRule rule) =>
        RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = rule.PermitLimit,
            Window = TimeSpan.FromSeconds(rule.WindowSeconds),
            QueueLimit = 0,
        });

    private static async ValueTask WriteTooManyRequestsAsync(OnRejectedContext context, CancellationToken ct)
    {
        var http = context.HttpContext;
        http.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
            http.Response.Headers.RetryAfter = ((int)Math.Ceiling(retryAfter.TotalSeconds)).ToString(CultureInfo.InvariantCulture);

        var logger = http.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("InternetCash.RateLimiting");
        // Ruta codificada (ToUriComponent) y sin saltos de línea (LogSanitizer): no puede falsear líneas del log.
        logger.LogWarning("Límite de peticiones superado en {Method} {Path} desde {Ip}", http.Request.Method, LogSanitizer.SingleLine(http.Request.Path.ToUriComponent()), ClientIp(http));

        await http.RequestServices.GetRequiredService<IProblemDetailsService>().WriteAsync(new ProblemDetailsContext
        {
            HttpContext = http,
            ProblemDetails = new ProblemDetails
            {
                Status = StatusCodes.Status429TooManyRequests,
                Detail = "Demasiadas solicitudes. Espere unos minutos e intente nuevamente.",
            },
        });
    }
}
