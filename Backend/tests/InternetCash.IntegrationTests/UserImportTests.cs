using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using DotNet.Testcontainers.Builders;
using DotNet.Testcontainers.Containers;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using static InternetCash.IntegrationTests.ImportTestSupport;

namespace InternetCash.IntegrationTests;

/// <summary>
/// D-3: la carga de usuarios no admite contraseñas; cada usuario recibe un correo (Mailpit real) para establecer la suya.
/// </summary>
[Collection(SqlServerCollection.Name)]
public class UserImportTests(SqlServerFixture sql) : IAsyncLifetime
{
    private readonly IContainer _mailpit = new ContainerBuilder("axllent/mailpit:v1.27")
        .WithPortBinding(1025, true)
        .WithPortBinding(8025, true)
        .WithWaitStrategy(Wait.ForUnixContainer().UntilInternalTcpPortIsAvailable(1025))
        .Build();

    public Task InitializeAsync() => _mailpit.StartAsync();
    public Task DisposeAsync() => _mailpit.DisposeAsync().AsTask();

    private ApiFactory Factory() => new(sql, settings: new Dictionary<string, string?>
    {
        ["RateLimits:BulkUpload:PermitLimit"] = "1000",
        ["Smtp:Host"] = _mailpit.Hostname,
        ["Smtp:Port"] = _mailpit.GetMappedPublicPort(1025).ToString(),
    });

    private HttpClient Mailpit() => new() { BaseAddress = new Uri($"http://{_mailpit.Hostname}:{_mailpit.GetMappedPublicPort(8025)}") };

    /// <summary>Espera el correo dirigido a la dirección indicada y devuelve el token del enlace.</summary>
    private async Task<string> InvitationTokenAsync(string to)
    {
        using var mailpit = Mailpit();
        for (var i = 0; i < 120; i++)
        {
            var found = await mailpit.GetFromJsonAsync<JsonElement>($"/api/v1/search?query={Uri.EscapeDataString($"to:{to}")}");
            var first = found.GetProperty("messages").EnumerateArray().FirstOrDefault();
            if (first.ValueKind == JsonValueKind.Object)
            {
                var message = await mailpit.GetFromJsonAsync<JsonElement>($"/api/v1/message/{first.GetProperty("ID").GetString()}");
                var html = message.GetProperty("HTML").GetString()!;
                Assert.DoesNotContain("contraseña:", html, StringComparison.OrdinalIgnoreCase); // nunca una contraseña en el correo
                return Regex.Match(html, "/auth/reset-password#token=([0-9a-f]{64})").Groups[1].Value;
            }
            await Task.Delay(250);
        }
        throw new TimeoutException($"No llegó la invitación a {to}.");
    }

    [Fact]
    public async Task Imported_users_have_no_password_and_set_it_from_the_invitation_email()
    {
        await using var factory = Factory();
        using var admin = await factory.AdminClientAsync();
        const string csv = """
            usuario,nombre,correo,rol
            invitado01,Ana Invitada,invitado01@it.local,CAJERO
            invitado02,Luis Invitado,invitado02@it.local,2
            invitado03,Correo Repetido,invitado01@it.local,CAJERO
            invitado04,Rol No Permitido,invitado04@it.local,ADMINISTRADOR
            """;

        var job = await WaitAsync(admin, await UploadAsync(admin, "users", File(csv, "usuarios.csv")));

        Assert.Equal("Completed", job.GetProperty("status").GetString());
        Assert.Equal(2, job.GetProperty("createdRows").GetInt32());
        Assert.Equal(2, job.GetProperty("failedRows").GetInt32());

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var users = await db.Users.Where(u => u.Username.StartsWith("invitado")).ToListAsync();
            Assert.Equal(2, users.Count);
            Assert.All(users, u => Assert.Equal(User.NoPassword, u.Password));
            Assert.All(users, u => Assert.Equal(UserStatuses.Active, u.StatusId)); // creados por el administrador
        }

        // Sin contraseña nadie puede entrar (401, no 500), ni siquiera con la marca "!".
        using var anonymous = factory.CreateClient();
        foreach (var password in new[] { "!", "Cualquiera2026" })
            Assert.Equal(HttpStatusCode.Unauthorized,
                (await anonymous.PostAsJsonAsync("/api/auth/login", new { username = "invitado01", password })).StatusCode);

        var token = await InvitationTokenAsync("invitado01@it.local");
        const string newPassword = "Invitado2026X";
        Assert.Equal(HttpStatusCode.OK, (await anonymous.PostAsJsonAsync("/api/auth/reset-password", new { token, newPassword })).StatusCode);
        Assert.False(string.IsNullOrEmpty(await ApiFactory.LoginAsync(anonymous, "invitado01", newPassword)));

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(InvitationStatuses.Sent, await db.UserInvitations.Where(i => i.User!.Username == "invitado01").Select(i => i.Status).SingleAsync());
            // La auditoría no guarda la contraseña ni su hash (el campo aparece enmascarado).
            Assert.False(await db.AuditLogs.AnyAsync(a => a.Details != null && (a.Details.Contains(newPassword) || a.Details.Contains("$2"))));
        }
    }

    [Theory]
    [InlineData("password")]
    [InlineData("Contraseña")]
    [InlineData("PASSWORD")]
    [InlineData("Clave Inicial")]
    public async Task A_file_with_a_password_column_is_rejected_and_not_stored(string passwordHeader)
    {
        await using var factory = Factory();
        using var admin = await factory.AdminClientAsync();
        var csv = $"Usuario,Nombre,Correo,{passwordHeader},Rol\ninvitado09,Ana Pérez,invitado09@it.local,Secreta2026X,CAJERO\n";

        var response = await admin.PostAsync("/api/users/bulk", File(csv, "u.csv"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var detail = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString();
        Assert.Contains("no debe incluir contraseñas", detail);
        Assert.DoesNotContain("Secreta2026X", detail);
        Assert.Empty(Directory.Exists(factory.ImportStorage) ? Directory.EnumerateFiles(factory.ImportStorage) : []);
        using var scope = factory.Services.CreateScope();
        Assert.False(await scope.ServiceProvider.GetRequiredService<AppDbContext>().ImportJobs.AnyAsync());
    }

    [Fact]
    public async Task Users_imported_by_a_manager_stay_pending_until_an_admin_approves_them()
    {
        await using var factory = Factory();
        using var admin = await factory.AdminClientAsync();
        using var manager = factory.ClientWithToken(await factory.CreateUserAndLoginAsync(admin, Roles.ManagerId, "gestorimp1"));

        var job = await WaitAsync(manager, await UploadAsync(manager, "users",
            File("usuario,nombre,correo,rol\ninvitado21,Pedro Pendiente,invitado21@it.local,CAJERO\n", "u.csv")));

        Assert.Equal(1, job.GetProperty("createdRows").GetInt32());
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(UserStatuses.Pending, await db.Users.Where(u => u.Username == "invitado21").Select(u => u.StatusId).SingleAsync());
    }
}
