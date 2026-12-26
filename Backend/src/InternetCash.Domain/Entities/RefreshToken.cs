namespace InternetCash.Domain.Entities;

/// <summary>
/// Token de refresco de una sesión de login. Solo se guarda su hash SHA-256. Cada uso lo consume y emite el
/// siguiente; volver a presentar uno ya consumido indica robo y cierra la sesión.
/// </summary>
public class RefreshToken
{
    public Guid RefreshTokenId { get; set; }
    public Guid SessionId { get; set; }
    public UserSession? Session { get; set; }
    public string TokenHash { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    /// <summary>Límite absoluto de la sesión: la rotación no lo extiende.</summary>
    public DateTime ExpiresAt { get; set; }
    public DateTime? UsedAt { get; set; }
}
