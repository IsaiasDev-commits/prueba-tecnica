namespace InternetCash.Api.Infrastructure;

/// <summary>Límites configurables (sección <c>RateLimits</c>). Los valores por defecto son los de producción.</summary>
public sealed class RateLimitOptions
{
    public const string Section = "RateLimits";

    /// <summary>Inicio de sesión, por IP: frena la fuerza bruta y el bloqueo masivo de cuentas ajenas.</summary>
    public RateLimitRule Login { get; set; } = new() { PermitLimit = 10, WindowSeconds = 60 };

    /// <summary>Solicitud y uso de enlaces de recuperación, por IP: frena el envío masivo de correos y la enumeración.</summary>
    public RateLimitRule PasswordRecovery { get; set; } = new() { PermitLimit = 5, WindowSeconds = 900 };

    /// <summary>
    /// Renovación de la sesión, por IP: holgado porque cada pestaña renueva cada ~15 min y una oficina comparte IP.
    /// </summary>
    public RateLimitRule Refresh { get; set; } = new() { PermitLimit = 60, WindowSeconds = 60 };

    /// <summary>Cargas masivas, por usuario autenticado: son las peticiones más costosas.</summary>
    public RateLimitRule BulkUpload { get; set; } = new() { PermitLimit = 5, WindowSeconds = 60 };
}
