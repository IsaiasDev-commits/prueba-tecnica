using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.IntegrationTests;

/// <summary>
/// La API completa (pipeline HTTP, autenticación, migraciones y procedimientos almacenados) sobre una base propia.
/// Las credenciales se generan en cada ejecución: no hay secretos en el repositorio.
/// </summary>
public class ApiFactory : WebApplicationFactory<Program>
{
    public const string AdminUsername = "admin2025";
    public static readonly string AdminPassword = $"It{Guid.NewGuid():N}"[..20] + "9A";

    private readonly SqlServerFixture _sql;
    private readonly string _environment;
    private readonly Dictionary<string, string?> _settings;

    public ApiFactory(SqlServerFixture sql, string environment = "Production", IDictionary<string, string?>? settings = null)
    {
        _sql = sql;
        _environment = environment;
        _settings = new Dictionary<string, string?>(settings ?? new Dictionary<string, string?>());
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment(_environment);
        builder.UseSetting("ConnectionStrings:Default", _sql.ConnectionString(Database));
        builder.UseSetting("Imports:StoragePath", ImportStorage);
        builder.UseSetting("Jwt:Key", $"clave-de-prueba-{Guid.NewGuid():N}");
        builder.UseSetting("Seed:AdminUsername", AdminUsername);
        builder.UseSetting("Seed:AdminPassword", AdminPassword);
        builder.UseSetting("Logging:LogLevel:Default", "Warning"); // salida de pruebas legible
        foreach (var (key, value) in _settings) builder.UseSetting(key, value);
        builder.ConfigureServices(s =>
        {
            s.AddSingleton<IStartupFilter, ThrowingEndpointFilter>();
            if (ConnectionIp is not null) s.AddSingleton<IStartupFilter>(new ConnectionIpFilter(ConnectionIp));
            TestServices?.Invoke(s);
        });
    }

    /// <summary>Base de datos propia; dos fábricas con la misma simulan un reinicio de la API.</summary>
    public string Database { get; init; } = $"it_{Guid.NewGuid():N}";

    /// <summary>Almacén temporal de importaciones (compartirlo junto con la base simula un reinicio).</summary>
    public string ImportStorage { get; init; } = Path.Combine(Path.GetTempPath(), $"it-imports-{Guid.NewGuid():N}");

    /// <summary>Sustituciones de servicios para una prueba concreta.</summary>
    public Action<IServiceCollection>? TestServices { get; init; }

    /// <summary>IP de la conexión TCP simulada (TestServer no tiene); p. ej. la del proxy inverso.</summary>
    public System.Net.IPAddress? ConnectionIp { get; init; }

    private sealed class ConnectionIpFilter(System.Net.IPAddress ip) : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use((context, nextMiddleware) =>
            {
                context.Connection.RemoteIpAddress = ip;
                return nextMiddleware(context);
            });
            next(app);
        };
    }

    /// <summary>Ruta solo de pruebas que lanza una excepción inesperada con datos sensibles en el mensaje.</summary>
    public const string ThrowingPath = "/__test/unexpected-error";
    public const string SecretInException = "Server=sql;Password=NoDebeVerse";

    private sealed class ThrowingEndpointFilter : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            next(app); // se añade al final: queda detrás del manejador de excepciones de Program
            app.Map(ThrowingPath, b => b.Run(_ => throw new InvalidOperationException(SecretInException)));
        };
    }

    /// <summary>Cliente con el token indicado.</summary>
    public HttpClient ClientWithToken(string token)
    {
        var client = CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    /// <summary>Crea (como administrador, queda activo) un usuario del rol indicado y devuelve su token.</summary>
    public async Task<string> CreateUserAndLoginAsync(HttpClient admin, int rolId, string username)
    {
        const string password = "Prueba2025X";
        var created = await admin.PostAsJsonAsync("/api/users",
            new { username, fullName = $"Usuario {username}", email = $"{username}@it.local", password, rolId });
        created.EnsureSuccessStatusCode();
        return await LoginAsync(CreateClient(), username, password);
    }

    /// <summary>Cliente autenticado como el administrador sembrado.</summary>
    public async Task<HttpClient> AdminClientAsync()
    {
        var client = CreateClient();
        var token = await LoginAsync(client, AdminUsername, AdminPassword);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    public static async Task<string> LoginAsync(HttpClient client, string username, string password)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login", new { username, password });
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<LoginBody>();
        return body!.Token;
    }

    private sealed record LoginBody(string Token);
}
