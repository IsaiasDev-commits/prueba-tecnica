using InternetCash.Application.Abstractions;

namespace InternetCash.Infrastructure.Services.Security;

public class BCryptPasswordHasher : IPasswordHasher
{
    /// <summary>Coste BCrypt (2^11 rondas); OWASP recomienda como mínimo 10. Cambiarlo no invalida los hashes existentes.</summary>
    private const int WorkFactor = 11;

    public string Hash(string password) => BCrypt.Net.BCrypt.HashPassword(password, workFactor: WorkFactor);

    private static readonly Lazy<string> DummyHash = new(() => BCrypt.Net.BCrypt.HashPassword(Guid.NewGuid().ToString("N"), workFactor: WorkFactor));

    public bool Verify(string password, string hash)
    {
        // Usuario sin contraseña establecida (carga masiva): mismo coste que una verificación real, así el tiempo
        // de respuesta no revela qué cuentas aún no la tienen.
        if (!hash.StartsWith("$2", StringComparison.Ordinal))
        {
            BCrypt.Net.BCrypt.Verify(password, DummyHash.Value);
            return false;
        }
        try
        {
            return BCrypt.Net.BCrypt.Verify(password, hash);
        }
        catch (BCrypt.Net.SaltParseException)
        {
            return false;
        }
    }
}
