namespace InternetCash.Infrastructure.Services.Security;

public class JwtOptions
{
    public const string Section = "Jwt";
    public string Issuer { get; set; } = "InternetCash";
    public string Audience { get; set; } = "InternetCash";
    public string Key { get; set; } = string.Empty;
    /// <summary>Vida del token de acceso. Es corto porque vive en memoria del navegador y se renueva con la cookie de refresco.</summary>
    public int ExpirationMinutes { get; set; } = 15;
}
