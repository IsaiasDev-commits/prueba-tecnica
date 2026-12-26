using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InternetCash.Domain;
using InternetCash.Infrastructure.Persistence;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.IntegrationTests;

[Collection(SqlServerCollection.Name)]
public class AuditTrailTests(SqlServerFixture sql)
{
    private const string Password = "Prueba2025X";

    [Fact]
    public async Task The_action_catalog_is_admin_only_and_lists_every_audited_action()
    {
        await using var factory = new ApiFactory(sql);
        using var admin = await factory.AdminClientAsync();

        var actions = await admin.GetFromJsonAsync<string[]>("/api/audit/actions");

        Assert.Equal(AuditActions.All, actions);
        Assert.Contains(AuditActions.CloseCash, actions!);
        Assert.Contains(AuditActions.ReportExported, actions!);
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/api/audit/actions")).StatusCode);
    }

    [Fact]
    public async Task Creating_and_deleting_a_user_is_audited_with_actor_ip_correlation_and_no_password()
    {
        await using var factory = new ApiFactory(sql) { ConnectionIp = IPAddress.Parse("198.51.100.7") };
        using var admin = await factory.AdminClientAsync();
        var adminId = await UserIdAsync(factory, ApiFactory.AdminUsername);

        using var create = new HttpRequestMessage(HttpMethod.Post, "/api/users")
        {
            Content = JsonContent.Create(new { username = "auditado1", fullName = "Usuario Auditado", email = "auditado1@it.local", password = Password, rolId = Roles.CashierId }),
        };
        create.Headers.Add("X-Correlation-Id", "it-audit-create-1");
        var created = await admin.SendAsync(create);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var userId = await UserIdAsync(factory, "auditado1");

        var createLog = Assert.Single(await SearchAsync(admin, $"entityType=User&entityId={userId}&action={AuditActions.Create}"));
        Assert.Equal(adminId, createLog.GetProperty("userId").GetInt32());
        Assert.Equal(ApiFactory.AdminUsername, createLog.GetProperty("username").GetString());
        Assert.Equal("198.51.100.7", createLog.GetProperty("ipAddress").GetString());
        Assert.Equal("it-audit-create-1", createLog.GetProperty("correlationId").GetString());
        var details = JsonDocument.Parse(createLog.GetProperty("details").GetString()!).RootElement;
        Assert.Equal("***", details.GetProperty("Password").GetString());
        Assert.Equal("auditado1", details.GetProperty("Username").GetString());

        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/users/{userId}")).StatusCode);
        var deleteLog = Assert.Single(await SearchAsync(admin, $"entityType=User&entityId={userId}&action={AuditActions.Delete}"));
        Assert.Contains("IsDeleted", deleteLog.GetProperty("details").GetString());

        // Ningún registro contiene la contraseña ni su hash.
        var hash = await WithDbAsync(factory, db => db.Users.IgnoreQueryFilters().Where(u => u.UserId == userId).Select(u => u.Password).SingleAsync());
        var all = await WithDbAsync(factory, db => db.AuditLogs.Select(a => a.Details ?? "").ToListAsync());
        Assert.DoesNotContain(all, d => d.Contains(Password) || d.Contains(hash));
    }

    [Fact]
    public async Task If_the_audit_record_cannot_be_written_the_audited_change_is_rolled_back()
    {
        await using var factory = new ApiFactory(sql);
        using var admin = await factory.AdminClientAsync();
        // Se fuerza el fallo de la segunda escritura (la auditoría), después de que la primera ya llegó a la base.
        await WithDbAsync(factory, db => db.Database.ExecuteSqlRawAsync(
            "ALTER TABLE auditlog WITH NOCHECK ADD CONSTRAINT ck_it_reject_cash CHECK (entitytype <> 'Cash')"));

        var response = await admin.PostAsJsonAsync("/api/cashes", new { cashDescription = "Caja sin auditoría", active = true });

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        Assert.False(await WithDbAsync(factory, db => db.Cashes.IgnoreQueryFilters().AnyAsync(c => c.CashDescription == "Caja sin auditoría")));
    }

    [Fact]
    public async Task Logins_are_audited_and_failed_attempts_have_no_actor()
    {
        await using var factory = new ApiFactory(sql);
        using var admin = await factory.AdminClientAsync();
        await factory.CreateUserAndLoginAsync(admin, Roles.CashierId, "cajeroaud1");
        var userId = await UserIdAsync(factory, "cajeroaud1");

        var failed = await factory.CreateClient().PostAsJsonAsync("/api/auth/login", new { username = "cajeroaud1", password = "Incorrecta2025" });
        Assert.Equal(HttpStatusCode.Unauthorized, failed.StatusCode);

        var failedLog = Assert.Single(await SearchAsync(admin, $"entityType=User&entityId={userId}&action={AuditActions.LoginFailed}"));
        Assert.Equal(JsonValueKind.Null, failedLog.GetProperty("userId").ValueKind);
        Assert.DoesNotContain("Incorrecta2025", failedLog.GetRawText());

        var logins = await SearchAsync(admin, $"userId={userId}&action={AuditActions.LoginSucceeded}");
        Assert.Single(logins);

        // Contabilidad de login (intentos, último acceso) no genera "update" de User: ya la cubren los eventos auth.*.
        Assert.Empty(await SearchAsync(admin, $"entityType=User&entityId={userId}&action={AuditActions.Update}"));
    }

    [Theory]
    [InlineData("UPDATE auditlog SET action = 'x'")]
    [InlineData("DELETE FROM auditlog")]
    public async Task The_audit_table_is_append_only(string statement)
    {
        await using var factory = new ApiFactory(sql);
        using var admin = await factory.AdminClientAsync(); // el login deja al menos un registro
        var count = await WithDbAsync(factory, db => db.AuditLogs.CountAsync());
        Assert.True(count > 0);

        var error = await Assert.ThrowsAsync<SqlException>(() => WithDbAsync(factory, db => db.Database.ExecuteSqlRawAsync(statement)));

        Assert.Contains("solo inserción", error.Message);
        Assert.Equal(count, await WithDbAsync(factory, db => db.AuditLogs.CountAsync()));
    }

    [Theory]
    [InlineData("pageSize=101", "pageSize")]
    [InlineData("page=0", "page")]
    [InlineData("from=2026-02-01&to=2026-01-01", "from")]
    public async Task Invalid_queries_are_rejected(string query, string field)
    {
        await using var factory = new ApiFactory(sql);
        using var admin = await factory.AdminClientAsync();

        var response = await admin.GetAsync($"/api/audit?{query}");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("errors").TryGetProperty(field, out _));
    }

    [Fact]
    public async Task Results_are_paged_newest_first()
    {
        await using var factory = new ApiFactory(sql);
        // Cuatro inicios de sesión; solo el último token sigue válido (una sesión por usuario).
        for (var i = 0; i < 3; i++) await ApiFactory.LoginAsync(factory.CreateClient(), ApiFactory.AdminUsername, ApiFactory.AdminPassword);
        using var admin = await factory.AdminClientAsync();

        var page = await admin.GetFromJsonAsync<JsonElement>($"/api/audit?action={AuditActions.LoginSucceeded}&pageSize=2&page=1");

        Assert.Equal(4, page.GetProperty("totalCount").GetInt32());
        Assert.Equal(2, page.GetProperty("pageSize").GetInt32());
        var ids = page.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetInt64()).ToList();
        Assert.Equal(2, ids.Count);
        Assert.True(ids[0] > ids[1]);
    }

    private static async Task<List<JsonElement>> SearchAsync(HttpClient admin, string query)
    {
        var page = await admin.GetFromJsonAsync<JsonElement>($"/api/audit?{query}&pageSize=100");
        return page.GetProperty("items").EnumerateArray().ToList();
    }

    private static Task<int> UserIdAsync(ApiFactory factory, string username) =>
        WithDbAsync(factory, db => db.Users.IgnoreQueryFilters().Where(u => u.Username == username).Select(u => u.UserId).SingleAsync());

    private static async Task<T> WithDbAsync<T>(ApiFactory factory, Func<AppDbContext, Task<T>> query)
    {
        using var scope = factory.Services.CreateScope();
        return await query(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }
}
