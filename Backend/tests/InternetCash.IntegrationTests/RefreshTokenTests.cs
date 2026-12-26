using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using InternetCash.Domain;
using InternetCash.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.IntegrationTests;

/// <summary>D-2: token de acceso corto + token de refresco rotatorio en cookie HttpOnly con detección de reutilización.</summary>
[Collection(SqlServerCollection.Name)]
public class RefreshTokenTests(SqlServerFixture sql)
{
    private const string Cookie = "ic_refresh";
    private const string FrontendOrigin = "http://localhost:4200";

    [Fact]
    public async Task Login_returns_a_short_access_token_and_sets_a_hardened_refresh_cookie()
    {
        await using var factory = new ApiFactory(sql);
        using var client = NoCookies(factory);

        var response = await client.PostAsJsonAsync("/api/auth/login", new { username = ApiFactory.AdminUsername, password = ApiFactory.AdminPassword });

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var lifetime = body.GetProperty("expiresAt").GetDateTime().ToUniversalTime() - DateTime.UtcNow;
        Assert.InRange(lifetime.TotalMinutes, 14, 15.1);
        Assert.False(body.TryGetProperty("refreshToken", out _)); // nunca en el cuerpo

        var setCookie = Assert.Single(response.Headers.GetValues("Set-Cookie"), c => c.StartsWith(Cookie + "=", StringComparison.Ordinal)).ToLowerInvariant();
        Assert.Contains("httponly", setCookie);
        Assert.Contains("secure", setCookie);
        Assert.Contains("samesite=strict", setCookie);
        Assert.Contains("path=/api/auth", setCookie);
        Assert.Contains("expires=", setCookie);
    }

    [Fact]
    public async Task Refresh_rotates_the_cookie_and_issues_a_working_access_token()
    {
        await using var factory = new ApiFactory(sql);
        using var client = NoCookies(factory);
        var (_, first) = await LoginAsync(client);

        var refreshed = await RefreshAsync(client, first);

        Assert.Equal(HttpStatusCode.OK, refreshed.StatusCode);
        var second = RefreshCookieValue(refreshed);
        Assert.NotEqual(first, second);
        var token = (await refreshed.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
        using var authed = factory.ClientWithToken(token);
        Assert.Equal(HttpStatusCode.OK, (await authed.GetAsync("/api/auth/me")).StatusCode);

        // El nuevo token de refresco también sirve (cadena de rotaciones).
        Assert.Equal(HttpStatusCode.OK, (await RefreshAsync(client, second)).StatusCode);
    }

    [Fact]
    public async Task Reusing_a_consumed_refresh_token_closes_the_session_and_is_audited()
    {
        await using var factory = new ApiFactory(sql);
        using var client = NoCookies(factory);
        var (accessToken, stolen) = await LoginAsync(client);
        var legit = await RefreshAsync(client, stolen);
        var legitCookie = RefreshCookieValue(legit);
        var legitAccess = (await legit.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;

        // El atacante presenta la copia ya consumida.
        var replay = await RefreshAsync(client, stolen);

        Assert.Equal(HttpStatusCode.Unauthorized, replay.StatusCode);
        Assert.Contains(replay.Headers.GetValues("Set-Cookie"), c => c.StartsWith(Cookie + "=;", StringComparison.Ordinal));
        // Las dos ramas quedan sin servicio: el refresco legítimo y los tokens de acceso emitidos.
        Assert.Equal(HttpStatusCode.Unauthorized, (await RefreshAsync(client, legitCookie)).StatusCode);
        using var authed = factory.ClientWithToken(legitAccess);
        Assert.Equal(HttpStatusCode.Unauthorized, (await authed.GetAsync("/api/auth/me")).StatusCode);
        using var original = factory.ClientWithToken(accessToken);
        Assert.Equal(HttpStatusCode.Unauthorized, (await original.GetAsync("/api/auth/me")).StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(1, await db.AuditLogs.CountAsync(a => a.Action == AuditActions.RefreshTokenReused));
    }

    [Fact]
    public async Task Logout_clears_the_cookie_and_the_refresh_token_stops_working()
    {
        await using var factory = new ApiFactory(sql);
        using var client = NoCookies(factory);
        var (accessToken, refresh) = await LoginAsync(client);

        using var logout = new HttpRequestMessage(HttpMethod.Post, "/api/auth/logout");
        logout.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        var response = await client.SendAsync(logout);

        response.EnsureSuccessStatusCode();
        Assert.Contains(response.Headers.GetValues("Set-Cookie"), c => c.StartsWith(Cookie + "=;", StringComparison.Ordinal));
        Assert.Equal(HttpStatusCode.Unauthorized, (await RefreshAsync(client, refresh)).StatusCode);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("no-es-un-token")]
    public async Task Refresh_without_a_valid_cookie_is_401(string? cookie)
    {
        await using var factory = new ApiFactory(sql);
        using var client = NoCookies(factory);

        var response = await RefreshAsync(client, cookie);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("unauthorized", problem.GetProperty("code").GetString());
        Assert.False(string.IsNullOrEmpty(problem.GetProperty("correlationId").GetString()));
    }

    [Fact]
    public async Task Refresh_from_a_foreign_origin_is_rejected_without_consuming_the_token()
    {
        await using var factory = new ApiFactory(sql);
        using var client = NoCookies(factory);
        var (_, refresh) = await LoginAsync(client);

        var foreign = await RefreshAsync(client, refresh, origin: "https://atacante.example");

        Assert.Equal(HttpStatusCode.Forbidden, foreign.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await RefreshAsync(client, refresh)).StatusCode); // sigue sin consumir
    }

    [Fact]
    public async Task Concurrent_refreshes_with_the_same_token_rotate_at_most_once()
    {
        await using var factory = new ApiFactory(sql);
        using var client = NoCookies(factory);
        var (_, refresh) = await LoginAsync(client);

        var results = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => RefreshAsync(client, refresh)));

        Assert.True(results.Count(r => r.StatusCode == HttpStatusCode.OK) <= 1);
        Assert.All(results, r => Assert.Contains(r.StatusCode, new[] { HttpStatusCode.OK, HttpStatusCode.Unauthorized }));
    }

    private static HttpClient NoCookies(ApiFactory factory) =>
        factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });

    private static async Task<(string AccessToken, string RefreshCookie)> LoginAsync(HttpClient client)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login", new { username = ApiFactory.AdminUsername, password = ApiFactory.AdminPassword });
        response.EnsureSuccessStatusCode();
        var token = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
        return (token, RefreshCookieValue(response));
    }

    private static async Task<HttpResponseMessage> RefreshAsync(HttpClient client, string? cookie, string origin = FrontendOrigin)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/refresh");
        request.Headers.Add("Origin", origin);
        if (cookie is not null) request.Headers.Add("Cookie", $"{Cookie}={cookie}");
        return await client.SendAsync(request);
    }

    private static string RefreshCookieValue(HttpResponseMessage response)
    {
        var header = response.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith(Cookie + "=", StringComparison.Ordinal));
        return header[(Cookie.Length + 1)..header.IndexOf(';')];
    }
}
