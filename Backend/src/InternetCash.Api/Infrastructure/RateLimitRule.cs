namespace InternetCash.Api.Infrastructure;

/// <summary>Límite de una política: <see cref="PermitLimit"/> peticiones por ventana de <see cref="WindowSeconds"/>.</summary>
public sealed class RateLimitRule
{
    public int PermitLimit { get; set; }
    public int WindowSeconds { get; set; }
}
