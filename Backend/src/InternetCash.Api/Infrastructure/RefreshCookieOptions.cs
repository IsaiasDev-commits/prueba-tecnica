namespace InternetCash.Api.Infrastructure;

public sealed class RefreshCookieOptions
{
    public const string Section = "Auth:RefreshCookie";
    /// <summary>Solo se desactiva si la aplicación se sirve por HTTP fuera de localhost (no recomendado).</summary>
    public bool Secure { get; set; } = true;
}
