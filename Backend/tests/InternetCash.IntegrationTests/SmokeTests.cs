using System.Net;
using Microsoft.Data.SqlClient;

namespace InternetCash.IntegrationTests;

[Collection(SqlServerCollection.Name)]
public class SmokeTests(SqlServerFixture sql)
{
    [Fact]
    public async Task Api_starts_against_real_sql_server_and_admin_can_log_in()
    {
        await using var factory = new ApiFactory(sql);
        using var client = await factory.AdminClientAsync();
        var response = await client.GetAsync("/api/users");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task With_migrate_on_startup_disabled_the_api_starts_without_touching_the_schema()
    {
        // Producción: migra la tarea `--migrate` con un login con DDL; la API arranca sin migrar (ADR 0010).
        await using var factory = new ApiFactory(sql, settings: new Dictionary<string, string?> { ["Database:MigrateOnStartup"] = "false" });
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/health/live")).StatusCode);

        await using var master = new SqlConnection(sql.ConnectionString("master"));
        await master.OpenAsync();
        await using var command = new SqlCommand("SELECT DB_ID(@name)", master);
        command.Parameters.AddWithValue("@name", factory.Database);
        Assert.Equal(DBNull.Value, await command.ExecuteScalarAsync()); // ni siquiera se creó la base
    }
}
