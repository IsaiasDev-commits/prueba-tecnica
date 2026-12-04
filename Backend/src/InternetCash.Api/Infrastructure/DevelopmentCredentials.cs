namespace InternetCash.Api.Infrastructure;

/// <summary>
/// Las credenciales predeterminadas (appsettings.Development.json, docker-compose y .env.example) son públicas
/// y solo sirven para desarrollo. Fuera del entorno Development la API se niega a arrancar si alguna se utiliza.
/// </summary>
public static class DevelopmentCredentials
{
    public static readonly string[] JwtKeys =
    {
        "clave-solo-para-desarrollo-local-no-usar-en-produccion",
        "cambie-esta-clave-jwt-de-desarrollo-por-una-segura-2025",
    };

    public const string AdminPassword = "Admin2025";
    public const string SqlPassword = "InternetCash#2025";

    public static void EnsureNotUsedOutsideDevelopment(IHostEnvironment environment, IConfiguration configuration)
    {
        if (environment.IsDevelopment()) return;

        var problems = FindProblems(configuration);
        if (problems.Count > 0)
            throw new InvalidOperationException(
                $"Entorno '{environment.EnvironmentName}': se detectaron credenciales de desarrollo ({string.Join(", ", problems)}). " +
                "Configure valores propios mediante variables de entorno o un archivo .env.");
    }

    public static List<string> FindProblems(IConfiguration configuration)
    {
        var problems = new List<string>();
        if (JwtKeys.Contains(configuration["Jwt:Key"])) problems.Add("Jwt:Key");
        if (configuration["Seed:AdminPassword"] == AdminPassword) problems.Add("Seed:AdminPassword");
        if (configuration.GetConnectionString("Default")?.Contains(SqlPassword, StringComparison.Ordinal) == true)
            problems.Add("ConnectionStrings:Default (contraseña sa)");
        return problems;
    }
}
