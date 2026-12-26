namespace InternetCash.Api.Infrastructure;

/// <summary>
/// Cookie del token de refresco: HttpOnly (JavaScript no la lee), SameSite=Strict (otro sitio no la envía) y
/// limitada a /api/auth (no viaja con el resto de peticiones).
/// </summary>
public static class RefreshCookie
{
    public const string Name = "ic_refresh";
    public const string Path = "/api/auth";

    public static string? Read(HttpRequest request) => request.Cookies[Name];

    public static void Write(HttpResponse response, string token, DateTime expiresAtUtc, bool secure) =>
        response.Cookies.Append(Name, token, Options(secure, new DateTimeOffset(DateTime.SpecifyKind(expiresAtUtc, DateTimeKind.Utc))));

    public static void Delete(HttpResponse response, bool secure) => response.Cookies.Delete(Name, Options(secure, null));

    private static CookieOptions Options(bool secure, DateTimeOffset? expires) => new()
    {
        HttpOnly = true,
        Secure = secure,
        SameSite = SameSiteMode.Strict,
        Path = Path,
        Expires = expires,
        IsEssential = true,
    };

    /// <summary>
    /// Defensa adicional a SameSite: si el navegador envía Origin, debe ser uno de los orígenes permitidos por CORS.
    /// Sin Origin (clientes que no son navegadores) se acepta: igualmente necesitan la cookie.
    /// </summary>
    public static bool IsAllowedOrigin(HttpRequest request, IReadOnlyCollection<string> allowedOrigins)
    {
        var origin = request.Headers.Origin.ToString();
        return string.IsNullOrEmpty(origin) || allowedOrigins.Contains(origin.TrimEnd('/'), StringComparer.OrdinalIgnoreCase);
    }
}
