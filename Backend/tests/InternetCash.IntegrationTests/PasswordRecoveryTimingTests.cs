using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using DotNet.Testcontainers.Builders;
using DotNet.Testcontainers.Containers;
using Xunit.Abstractions;

namespace InternetCash.IntegrationTests;

/// <summary>
/// Hallazgo S5: «olvidé mi contraseña» no debe permitir saber si un correo está registrado, ni por el tiempo de
/// respuesta ni por el resultado. Se mide contra un servidor SMTP real (Mailpit).
/// </summary>
[Collection(SqlServerCollection.Name)]
public class PasswordRecoveryTimingTests(SqlServerFixture sql, ITestOutputHelper output) : IAsyncLifetime
{
    /// <summary>Versión fijada de Mailpit (la de docker-compose usa :latest; se fijará en la fase 10).</summary>
    private const string MailpitImage = "axllent/mailpit:v1.27";
    private readonly IContainer _mailpit = new ContainerBuilder(MailpitImage)
        .WithPortBinding(1025, true)
        .WithPortBinding(8025, true)
        .WithWaitStrategy(Wait.ForUnixContainer().UntilInternalTcpPortIsAvailable(1025))
        .Build();

    public Task InitializeAsync() => _mailpit.StartAsync();
    public Task DisposeAsync() => _mailpit.DisposeAsync().AsTask();

    private ApiFactory Factory(IDictionary<string, string?>? extra = null)
    {
        var settings = new Dictionary<string, string?>
        {
            ["RateLimits:PasswordRecovery:PermitLimit"] = "1000",
            ["Smtp:Host"] = _mailpit.Hostname,
            ["Smtp:Port"] = _mailpit.GetMappedPublicPort(1025).ToString(),
        };
        foreach (var (k, v) in extra ?? new Dictionary<string, string?>()) settings[k] = v;
        return new ApiFactory(sql, settings: settings);
    }

    private static async Task<(double MedianMs, HttpStatusCode Status)> MeasureAsync(HttpClient client, string email, int samples)
    {
        var times = new List<double>();
        var status = HttpStatusCode.OK;
        for (var i = 0; i < samples; i++)
        {
            var sw = Stopwatch.StartNew();
            var response = await client.PostAsJsonAsync("/api/auth/forgot-password", new { email });
            sw.Stop();
            times.Add(sw.Elapsed.TotalMilliseconds);
            status = response.StatusCode;
        }
        times.Sort();
        return (times[times.Count / 2], status);
    }

    [Fact]
    [Trait("Category", "Measurement")]
    public async Task Response_time_does_not_reveal_whether_the_email_exists()
    {
        await using var factory = Factory();
        using var client = factory.CreateClient();
        await MeasureAsync(client, "calentamiento@it.local", 5); // JIT y conexiones

        var unknown = await MeasureAsync(client, "nadie@it.local", 25);
        var known = await MeasureAsync(client, "admin@internetcash.local", 25);

        output.WriteLine($"Correo inexistente: mediana {unknown.MedianMs:F1} ms ({(int)unknown.Status})");
        output.WriteLine($"Correo registrado:  mediana {known.MedianMs:F1} ms ({(int)known.Status})");
        output.WriteLine($"Diferencia: {known.MedianMs - unknown.MedianMs:F1} ms");

        Assert.Equal(HttpStatusCode.OK, known.Status);
        Assert.Equal(HttpStatusCode.OK, unknown.Status);
        // Línea base en v1 con este mismo SMTP local: 4,9 ms frente a 27,5 ms (docs/evidence/phase4/s5-timing.txt).
        Assert.True(Math.Abs(known.MedianMs - unknown.MedianMs) < 5, "El tiempo de respuesta revela si el correo existe.");
    }

    [Fact]
    public async Task The_reset_email_still_arrives_and_its_link_changes_the_password()
    {
        await using var factory = Factory();
        using var client = factory.CreateClient();
        using var mailpit = new HttpClient { BaseAddress = new Uri($"http://{_mailpit.Hostname}:{_mailpit.GetMappedPublicPort(8025)}") };

        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/auth/forgot-password", new { email = "admin@internetcash.local" })).StatusCode);

        // El correo se envía en segundo plano: se espera a que llegue (máx. 15 s).
        string? token = null;
        for (var i = 0; i < 60 && token is null; i++)
        {
            var list = await mailpit.GetFromJsonAsync<System.Text.Json.JsonElement>("/api/v1/messages");
            var first = list.GetProperty("messages").EnumerateArray().FirstOrDefault();
            if (first.ValueKind == System.Text.Json.JsonValueKind.Object)
            {
                var message = await mailpit.GetFromJsonAsync<System.Text.Json.JsonElement>($"/api/v1/message/{first.GetProperty("ID").GetString()}");
                Assert.Equal("admin@internetcash.local", message.GetProperty("To")[0].GetProperty("Address").GetString());
                token = System.Text.RegularExpressions.Regex.Match(message.GetProperty("HTML").GetString()!, "token=([0-9a-f]{64})").Groups[1].Value;
            }
            else await Task.Delay(250);
        }
        Assert.False(string.IsNullOrEmpty(token), "No llegó el correo de recuperación.");

        const string newPassword = "Nueva2026Clave";
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/auth/reset-password", new { token, newPassword })).StatusCode);
        Assert.False(string.IsNullOrEmpty(await ApiFactory.LoginAsync(client, ApiFactory.AdminUsername, newPassword)));
    }

    [Fact]
    public async Task Smtp_failure_does_not_reveal_whether_the_email_exists()
    {
        // Servidor SMTP inalcanzable.
        await using var factory = Factory(new Dictionary<string, string?> { ["Smtp:Host"] = "127.0.0.1", ["Smtp:Port"] = "9" });
        using var client = factory.CreateClient();

        var unknown = await client.PostAsJsonAsync("/api/auth/forgot-password", new { email = "nadie@it.local" });
        var known = await client.PostAsJsonAsync("/api/auth/forgot-password", new { email = "admin@internetcash.local" });

        Assert.Equal(unknown.StatusCode, known.StatusCode);
        Assert.Equal(await unknown.Content.ReadAsStringAsync(), await known.Content.ReadAsStringAsync());
    }
}
