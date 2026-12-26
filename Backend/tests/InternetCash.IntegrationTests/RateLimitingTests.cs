using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InternetCash.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.IntegrationTests;

/// <summary>Limitación de peticiones (S2) y cabeceras reenviadas de confianza (S7).</summary>
[Collection(SqlServerCollection.Name)]
public class RateLimitingTests(SqlServerFixture sql)
{
    private static readonly Dictionary<string, string?> LowLimits = new()
    {
        ["RateLimits:Login:PermitLimit"] = "3",
        ["RateLimits:Login:WindowSeconds"] = "60",
        ["RateLimits:PasswordRecovery:PermitLimit"] = "2",
        ["RateLimits:PasswordRecovery:WindowSeconds"] = "60",
        ["RateLimits:BulkUpload:PermitLimit"] = "1",
        ["RateLimits:BulkUpload:WindowSeconds"] = "60",
    };

    private static async Task<HttpResponseMessage> BadLoginAsync(HttpClient client, string? forwardedFor = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = JsonContent.Create(new { username = "noexiste2025", password = "Mala1234X" }),
        };
        if (forwardedFor is not null) request.Headers.Add("X-Forwarded-For", forwardedFor);
        return await client.SendAsync(request);
    }

    [Fact]
    public async Task Login_is_limited_per_client_with_a_429_problem_and_retry_after()
    {
        await using var factory = new ApiFactory(sql, settings: LowLimits);
        using var client = factory.CreateClient();

        for (var i = 0; i < 3; i++) Assert.Equal(HttpStatusCode.Unauthorized, (await BadLoginAsync(client)).StatusCode);
        var limited = await BadLoginAsync(client);

        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.True(limited.Headers.RetryAfter?.Delta > TimeSpan.Zero);
        var problem = await limited.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("too_many_requests", problem.GetProperty("code").GetString());
        Assert.True(problem.TryGetProperty("correlationId", out _));
    }

    [Fact]
    public async Task Forged_forwarded_for_headers_do_not_bypass_the_limit_without_a_trusted_proxy()
    {
        await using var factory = new ApiFactory(sql, settings: LowLimits) { ConnectionIp = IPAddress.Parse("203.0.113.9") };
        using var client = factory.CreateClient();

        for (var i = 0; i < 3; i++) await BadLoginAsync(client, $"198.51.100.{i}");
        Assert.Equal(HttpStatusCode.TooManyRequests, (await BadLoginAsync(client, "198.51.100.200")).StatusCode);
    }

    [Fact]
    public async Task Behind_a_trusted_proxy_each_client_ip_has_its_own_limit_and_is_recorded()
    {
        var settings = new Dictionary<string, string?>(LowLimits) { ["ForwardedHeaders:KnownProxies:0"] = "10.0.0.5" };
        await using var factory = new ApiFactory(sql, settings: settings) { ConnectionIp = IPAddress.Parse("10.0.0.5") };
        using var client = factory.CreateClient();

        for (var i = 0; i < 3; i++) await BadLoginAsync(client, "198.51.100.1");
        Assert.Equal(HttpStatusCode.TooManyRequests, (await BadLoginAsync(client, "198.51.100.1")).StatusCode);
        // Otro cliente detrás del mismo proxy no queda bloqueado. Lo que un cliente escriba a la izquierda se ignora.
        Assert.Equal(HttpStatusCode.Unauthorized, (await BadLoginAsync(client, "198.51.100.1, 198.51.100.2")).StatusCode);

        // La IP registrada en la sesión es la del cliente, no la del proxy.
        using var login = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = JsonContent.Create(new { username = ApiFactory.AdminUsername, password = ApiFactory.AdminPassword }),
        };
        login.Headers.Add("X-Forwarded-For", "198.51.100.77");
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(login)).StatusCode);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var ip = await db.UserSessions.Where(s => s.Active).Select(s => s.IpAddress).SingleAsync();
        Assert.Equal("198.51.100.77", ip);
    }

    [Fact]
    public async Task Behind_a_tls_proxy_and_nginx_the_client_ip_is_two_hops_back()
    {
        // Producción: proxy TLS del host → nginx (contenedor web) → API. nginx ve al proxy TLS por la puerta de enlace de
        // la red de Docker (10.0.0.1) y lo añade al final de X-Forwarded-For; el proxy TLS ya había añadido al cliente.
        var settings = new Dictionary<string, string?>(LowLimits)
        {
            ["ForwardedHeaders:KnownNetworks:0"] = "10.0.0.0/24",
            ["ForwardedHeaders:ForwardLimit"] = "2",
        };
        await using var factory = new ApiFactory(sql, settings: settings) { ConnectionIp = IPAddress.Parse("10.0.0.5") };
        using var client = factory.CreateClient();

        // Lo que el cliente escriba a la izquierda (6.6.6.6) se ignora: solo se cuentan dos saltos de confianza.
        for (var i = 0; i < 3; i++) await BadLoginAsync(client, "6.6.6.6, 198.51.100.1, 10.0.0.1");
        Assert.Equal(HttpStatusCode.TooManyRequests, (await BadLoginAsync(client, "7.7.7.7, 198.51.100.1, 10.0.0.1")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await BadLoginAsync(client, "198.51.100.2, 10.0.0.1")).StatusCode);

        using var login = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = JsonContent.Create(new { username = ApiFactory.AdminUsername, password = ApiFactory.AdminPassword }),
        };
        login.Headers.Add("X-Forwarded-For", "198.51.100.77, 10.0.0.1");
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(login)).StatusCode);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal("198.51.100.77", await db.UserSessions.Where(s => s.Active).Select(s => s.IpAddress).SingleAsync());
    }

    [Fact]
    public async Task Password_recovery_is_limited()
    {
        await using var factory = new ApiFactory(sql, settings: LowLimits);
        using var client = factory.CreateClient();
        for (var i = 0; i < 2; i++)
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/auth/forgot-password", new { email = "nadie@it.local" })).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await client.PostAsJsonAsync("/api/auth/forgot-password", new { email = "nadie@it.local" })).StatusCode);
    }

    [Fact]
    public async Task Bulk_uploads_are_limited_per_user()
    {
        await using var factory = new ApiFactory(sql, settings: LowLimits);
        using var admin = await factory.AdminClientAsync();

        static MultipartFormDataContent Csv() => new()
        {
            { new ByteArrayContent("username,fullName,email,rolId\n"u8.ToArray()) { Headers = { ContentType = new("text/csv") } }, "file", "u.csv" },
        };
        var first = await admin.PostAsync("/api/users/bulk", Csv());
        Assert.NotEqual(HttpStatusCode.TooManyRequests, first.StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await admin.PostAsync("/api/users/bulk", Csv())).StatusCode);
    }
}
