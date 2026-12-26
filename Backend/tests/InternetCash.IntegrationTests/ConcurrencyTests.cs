using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using InternetCash.Application.Abstractions;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.IntegrationTests;

/// <summary>
/// Fase 6 (C3): los escenarios de <c>Backend/tests/concurrency/concurrency-check.mjs</c>, que solo se ejecutaban a mano
/// contra un entorno levantado, pasan a xUnit sobre SQL Server real y corren en CI. También verifica que las bases
/// creadas por las migraciones tienen READ_COMMITTED_SNAPSHOT (C5).
/// </summary>
[Collection(SqlServerCollection.Name)]
public partial class ConcurrencyTests(SqlServerFixture sql)
{
    private static Task<int> OpenSessionsAsync(ApiFactory f, int cashId) =>
        CashScenario.ScalarAsync(f, $"SELECT COUNT(*) AS Value FROM dbo.cashsession WHERE cash_cashid = {cashId} AND enddate IS NULL");

    private static Task<string?> TurnStatusAsync(ApiFactory f, int turnId) =>
        CashScenario.TextAsync(f, $"SELECT attentionstatus_statusid AS Value FROM dbo.turn WHERE turnid = {turnId}");

    [Fact]
    public async Task Two_cashiers_opening_the_same_cash_concurrently_get_a_single_session()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var a = await s.LoginAsync(s.CashierA);
        var b = await s.LoginAsync(s.CashierB);

        var responses = await Task.WhenAll(Enumerable.Range(0, 5).SelectMany(_ => new[]
        {
            a.PostAsync($"/api/cashes/{s.CashId}/open", null), b.PostAsync($"/api/cashes/{s.CashId}/open", null),
        }));

        var owners = new HashSet<int>();
        foreach (var r in responses.Where(r => r.StatusCode == HttpStatusCode.OK))
            owners.Add((await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("userId").GetInt32());
        Assert.Single(owners);
        Assert.Contains(responses, r => r.StatusCode == HttpStatusCode.Conflict);
        Assert.All(responses, r => Assert.Contains(r.StatusCode, new[] { HttpStatusCode.OK, HttpStatusCode.Conflict }));
        Assert.Equal(1, await OpenSessionsAsync(factory, s.CashId));
    }

    [Fact]
    public async Task Concurrent_turn_calls_leave_the_cashier_with_one_turn_in_attention()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var cashier = await s.LoginAsync(s.CashierA);
        await CashScenario.PostAsync(cashier, $"/api/cashes/{s.CashId}/open", null);
        var ids = new[] { await s.NewTurnAsync(), await s.NewTurnAsync(), await s.NewTurnAsync() };

        var responses = await Task.WhenAll(ids.SelectMany(id => new[]
        {
            cashier.PostAsync($"/api/turns/{id}/call", null), cashier.PostAsync($"/api/turns/{id}/call", null),
        }));

        Assert.Equal(1, await CashScenario.ScalarAsync(factory,
            $"SELECT COUNT(*) AS Value FROM dbo.turn WHERE usercashierid = {s.CashierA.UserId} AND attentionstatus_statusid = 'EAT'"));
        Assert.Contains(responses, r => r.StatusCode == HttpStatusCode.OK);
        Assert.DoesNotContain(responses, r => (int)r.StatusCode >= 500);
    }

    [Fact]
    public async Task Operations_racing_a_logout_never_land_after_the_cash_is_closed()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var cashier = await s.LoginAsync(s.CashierA);
        await CashScenario.PostAsync(cashier, $"/api/cashes/{s.CashId}/open", null);
        var turnId = await s.NewTurnAsync();
        await CashScenario.PostAsync(cashier, $"/api/turns/{turnId}/call", null);

        var operations = Enumerable.Range(0, 15)
            .Select(i => cashier.PostAsJsonAsync("/api/attentions", new { turnId, clientId = s.ClientId, detail = $"op {i}" })).ToList();
        var logout = cashier.PostAsync("/api/auth/logout", null);
        var responses = await Task.WhenAll(operations);
        await logout;

        Assert.All(responses, r => Assert.Contains(r.StatusCode, new[] { HttpStatusCode.Created, HttpStatusCode.Unauthorized, HttpStatusCode.Conflict }));
        Assert.Equal(0, await CashScenario.ScalarAsync(factory, $"""
            SELECT COUNT(*) AS Value FROM dbo.attention a
            JOIN dbo.cashsession cs ON cs.cash_cashid = {s.CashId} AND cs.user_userid = {s.CashierA.UserId}
            WHERE a.turn_turnid = {turnId} AND cs.enddate IS NOT NULL AND a.attentiondate > cs.enddate
            """));
        Assert.Equal("PEN", await TurnStatusAsync(factory, turnId));
        var after = await cashier.PostAsJsonAsync("/api/attentions", new { turnId, clientId = s.ClientId, detail = "tras logout" });
        Assert.Equal(HttpStatusCode.Unauthorized, after.StatusCode);
    }

    [Fact]
    public async Task An_abandoned_cash_session_returns_its_turn_to_the_queue_and_stops_the_old_cashier()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var first = await s.LoginAsync(s.CashierA);
        await CashScenario.PostAsync(first, $"/api/cashes/{s.CashId}/open", null);
        var turnId = await s.NewTurnAsync();
        await CashScenario.PostAsync(first, $"/api/turns/{turnId}/call", null);
        await CashScenario.SqlAsync(factory,
            $"UPDATE dbo.cashsession SET lastactivity = DATEADD(MINUTE, -45, SYSUTCDATETIME()) WHERE cash_cashid = {s.CashId} AND enddate IS NULL");

        var second = await s.LoginAsync(s.CashierB);
        var opened = await second.PostAsync($"/api/cashes/{s.CashId}/open", null);

        Assert.Equal(HttpStatusCode.OK, opened.StatusCode);
        Assert.Equal("PEN", await TurnStatusAsync(factory, turnId));
        Assert.Equal(HttpStatusCode.Conflict, (await first.PostAsync($"/api/turns/{turnId}/call", null)).StatusCode);
        Assert.Equal(1, await OpenSessionsAsync(factory, s.CashId));
    }

    [Fact]
    public async Task A_reset_token_used_in_parallel_changes_the_password_exactly_once()
    {
        var mail = new CapturedMail();
        // El límite de recuperación (5 por IP cada 15 min) respondería 429 a la mayoría de las 11 peticiones y la prueba
        // no ejercería la carrera sobre el token; se eleva solo aquí (RateLimitingTests cubre el límite).
        var settings = new Dictionary<string, string?> { ["RateLimits:PasswordRecovery:PermitLimit"] = "100" };
        await using var factory = new ApiFactory(sql, settings: settings) { TestServices = s => s.AddSingleton<IEmailSender>(mail) };
        var scenario = await CashScenario.CreateAsync(factory);
        using var anonymous = factory.CreateClient();
        var email = $"{scenario.CashierB.Username}@it.local";

        Assert.Equal(HttpStatusCode.OK, (await anonymous.PostAsJsonAsync("/api/auth/forgot-password", new { email })).StatusCode);
        var token = await mail.TokenForAsync(email);
        var passwords = Enumerable.Range(0, 10).Select(i => $"Paralela{i}Xy").ToArray();
        var responses = await Task.WhenAll(passwords.Select(p =>
            anonymous.PostAsJsonAsync("/api/auth/reset-password", new { token, newPassword = p })));

        var winners = passwords.Where((_, i) => responses[i].StatusCode == HttpStatusCode.OK).ToList();
        Assert.Single(winners);
        Assert.Equal(passwords.Length - 1, responses.Count(r => r.StatusCode == HttpStatusCode.BadRequest));
        Assert.False(string.IsNullOrEmpty(await ApiFactory.LoginAsync(anonymous, scenario.CashierB.Username, winners[0])));
    }

    [Fact]
    public async Task Databases_created_by_the_migrations_use_read_committed_snapshot()
    {
        await using var factory = new ApiFactory(sql);
        using var _ = await factory.AdminClientAsync(); // arranca la API: aplica las migraciones y crea la base

        Assert.Equal(1, await CashScenario.ScalarAsync(factory,
            "SELECT CAST(is_read_committed_snapshot_on AS int) AS Value FROM sys.databases WHERE name = DB_NAME()"));
    }

    /// <summary>Sustituye el envío de correo: guarda los mensajes para leer el enlace de recuperación.</summary>
    private sealed partial class CapturedMail : IEmailSender
    {
        private readonly ConcurrentQueue<(string To, string Body)> _sent = new();

        public Task SendAsync(string to, string subject, string htmlBody, CancellationToken ct = default)
        {
            _sent.Enqueue((to, htmlBody));
            return Task.CompletedTask;
        }

        /// <summary>El correo se envía en segundo plano: espera hasta 15 s.</summary>
        public async Task<string> TokenForAsync(string to)
        {
            for (var i = 0; i < 60; i++)
            {
                var message = _sent.FirstOrDefault(m => m.To == to);
                if (message.Body is not null) return TokenPattern().Match(message.Body).Groups[1].Value;
                await Task.Delay(250);
            }
            throw new TimeoutException($"No llegó el correo de recuperación a {to}.");
        }

        [GeneratedRegex("token=([0-9a-f]{64})")]
        private static partial Regex TokenPattern();
    }
}
