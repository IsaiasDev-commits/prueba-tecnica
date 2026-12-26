using System.Text.Json;
using InternetCash.Api.Infrastructure;
using InternetCash.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace InternetCash.IntegrationTests;

/// <summary>
/// Fase 6 (C4): un interbloqueo real de SQL Server se responde 503 + Retry-After con código propio, en lugar de un 500
/// genérico, para que el cliente reintente (SQL Server revirtió la transacción víctima completa).
/// </summary>
[Collection(SqlServerCollection.Name)]
public class DeadlockTests(SqlServerFixture sql)
{
    /// <summary>Dos transacciones bloquean dos filas en orden inverso: SQL Server elige una víctima (1205).</summary>
    private static async Task<SqlException> ProvokeDeadlockAsync(string connectionString)
    {
        await using var a = new SqlConnection(connectionString);
        await using var b = new SqlConnection(connectionString);
        await a.OpenAsync();
        await b.OpenAsync();
        await using var ta = (SqlTransaction)await a.BeginTransactionAsync();
        await using var tb = (SqlTransaction)await b.BeginTransactionAsync();
        await using var lockRolA = new SqlCommand("UPDATE dbo.rol SET rolname = rolname WHERE rolid = 1", a, ta);
        await using var lockStatusB = new SqlCommand("UPDATE dbo.userstatus SET description = description WHERE statusid = 'ACT'", b, tb);
        await using var waitStatusA = new SqlCommand("UPDATE dbo.userstatus SET description = description WHERE statusid = 'ACT'", a, ta);
        await using var waitRolB = new SqlCommand("UPDATE dbo.rol SET rolname = rolname WHERE rolid = 1", b, tb);
        await lockRolA.ExecuteNonQueryAsync();
        await lockStatusB.ExecuteNonQueryAsync();

        var first = waitStatusA.ExecuteNonQueryAsync();
        await Task.Delay(300); // a queda esperando a b
        var second = waitRolB.ExecuteNonQueryAsync();

        foreach (var command in new[] { first, second })
        {
            try { await command; }
            catch (SqlException ex) { return ex; }
        }
        throw new InvalidOperationException("No se produjo el interbloqueo.");
    }

    [Fact]
    public async Task A_deadlock_victim_is_answered_503_with_retry_after_and_a_stable_code()
    {
        await using var factory = new ApiFactory(sql);
        using var _ = factory.CreateClient(); // arranca la API: crea y migra la base
        var deadlock = await ProvokeDeadlockAsync(sql.ConnectionString(factory.Database));
        Assert.True(SqlServerErrors.IsDeadlock(deadlock), $"Se esperaba 1205 y llegó {deadlock.Number}.");
        // Como llega desde EF: envuelta en otra excepción.
        var wrapped = new InvalidOperationException("EF", deadlock);

        using var scope = factory.Services.CreateScope();
        var context = new DefaultHttpContext { RequestServices = scope.ServiceProvider };
        context.Request.Method = "POST";
        context.Request.Path = "/api/payments";
        context.Response.Body = new MemoryStream();
        var handler = new AppExceptionHandler(scope.ServiceProvider.GetRequiredService<IProblemDetailsService>(),
            NullLogger<AppExceptionHandler>.Instance);

        Assert.True(await handler.TryHandleAsync(context, wrapped, CancellationToken.None));

        Assert.Equal(StatusCodes.Status503ServiceUnavailable, context.Response.StatusCode);
        Assert.Equal("1", context.Response.Headers.RetryAfter.ToString());
        context.Response.Body.Position = 0;
        var body = await JsonSerializer.DeserializeAsync<JsonElement>(context.Response.Body);
        Assert.Equal("transient_failure", body.GetProperty("code").GetString());
        Assert.Equal(AppExceptionHandler.DeadlockMessage, body.GetProperty("detail").GetString());
        Assert.DoesNotContain("deadlock", body.ToString(), StringComparison.OrdinalIgnoreCase); // sin detalles internos
    }
}
