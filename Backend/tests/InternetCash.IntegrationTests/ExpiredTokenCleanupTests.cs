using System.Net.Http.Json;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Infrastructure.Persistence;
using InternetCash.Infrastructure.Services.Security;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.IntegrationTests;

/// <summary>Limpieza de tokens caducados (pendiente de la fase 4): sin ella, refreshtoken crece con cada renovación.</summary>
[Collection(SqlServerCollection.Name)]
public class ExpiredTokenCleanupTests(SqlServerFixture sql)
{
    /// <summary>
    /// Las pruebas llaman al purgador directamente. <see cref="ExpiredTokenCleanupService"/> purga también al arrancar,
    /// en paralelo: si su ciclo caía entre la inserción de los trabajos y la de sus errores, borraba los trabajos y la
    /// segunda inserción violaba la FK de <c>importjoberror</c> (fallo intermitente en CI, reproducido ejecutando el
    /// purgado entre los dos <c>SaveChanges</c>). Sin el servicio, el resultado no depende del orden de ejecución.
    /// </summary>
    private ApiFactory FactoryWithoutBackgroundCleanup() => new(sql)
    {
        TestServices = services =>
        {
            foreach (var d in services.Where(d => d.ImplementationType == typeof(ExpiredTokenCleanupService)).ToList())
                services.Remove(d);
        },
    };

    [Fact]
    public async Task Tokens_expired_more_than_a_day_ago_are_deleted_and_the_rest_are_kept()
    {
        await using var factory = FactoryWithoutBackgroundCleanup();
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        // Inicio de sesión real: crea la sesión y su token de refresco vigente (cookie Secure: se reenvía a mano).
        var login = await client.PostAsJsonAsync("/api/auth/login", new { username = ApiFactory.AdminUsername, password = ApiFactory.AdminPassword });
        login.EnsureSuccessStatusCode();
        var cookie = login.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith("ic_refresh=", StringComparison.Ordinal)).Split(';')[0];

        var now = DateTime.UtcNow;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var session = await db.UserSessions.SingleAsync();
            var adminId = session.UserId;
            db.RefreshTokens.AddRange(
                Token(session.SessionId, "viejo-usado", now.AddDays(-3), usedAt: now.AddDays(-3.5)),
                Token(session.SessionId, "viejo-sin-usar", now.AddDays(-2)),
                Token(session.SessionId, "caducado-hace-horas", now.AddHours(-3))); // dentro del día de margen
            db.PasswordResets.AddRange(
                new PasswordReset { UserId = adminId, TokenHash = Hash("reset-viejo"), CreatedAt = now.AddDays(-2), ExpiresAt = now.AddDays(-2).AddMinutes(30) },
                new PasswordReset { UserId = adminId, TokenHash = Hash("reset-vigente"), CreatedAt = now, ExpiresAt = now.AddMinutes(30) });
            await db.SaveChangesAsync();
        }

        using (var scope = factory.Services.CreateScope())
        {
            var (refresh, resets) = await scope.ServiceProvider.GetRequiredService<ExpiredTokenPurger>().PurgeAsync(now);
            Assert.Equal(2, refresh);
            Assert.Equal(1, resets);

            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(2, await db.RefreshTokens.CountAsync()); // el del inicio de sesión y el caducado hace horas
            Assert.Equal(Hash("reset-vigente"), await db.PasswordResets.Select(r => r.TokenHash).SingleAsync());
            Assert.Equal(1, await db.UserSessions.CountAsync()); // las sesiones se conservan
        }

        // La sesión sigue renovándose con su token vigente.
        using var refreshRequest = new HttpRequestMessage(HttpMethod.Post, "/api/auth/refresh");
        refreshRequest.Headers.Add("Origin", "http://localhost:4200");
        refreshRequest.Headers.Add("Cookie", cookie);
        Assert.Equal(System.Net.HttpStatusCode.OK, (await client.SendAsync(refreshRequest)).StatusCode);
    }

    [Fact]
    public async Task Finished_imports_older_than_the_retention_are_deleted_with_their_errors()
    {
        await using var factory = FactoryWithoutBackgroundCleanup();
        var now = DateTime.UtcNow;
        ImportJob Job(string status, DateTime? finishedAt, int adminId) => new()
        {
            ImportJobId = Guid.NewGuid(),
            Kind = "clients",
            Status = status,
            FileName = "x.csv",
            FileSha256 = Hash(Guid.NewGuid().ToString()),
            CreatedBy = adminId,
            CreatedAt = (finishedAt ?? now).AddMinutes(-5),
            FinishedAt = finishedAt,
        };

        Guid oldCompleted, oldFailed, recent, stuck;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var adminId = await db.Users.Where(u => u.Username == ApiFactory.AdminUsername).Select(u => u.UserId).SingleAsync();
            var jobs = new[]
            {
                Job(ImportJobStatuses.Completed, now.AddDays(-91), adminId),
                Job(ImportJobStatuses.Failed, now.AddDays(-120), adminId),
                Job(ImportJobStatuses.Completed, now.AddDays(-89), adminId), // dentro de la retención
                Job(ImportJobStatuses.Queued, null, adminId),                // sin terminar: nunca se borra
            };
            db.ImportJobs.AddRange(jobs);
            await db.SaveChangesAsync();
            (oldCompleted, oldFailed, recent, stuck) = (jobs[0].ImportJobId, jobs[1].ImportJobId, jobs[2].ImportJobId, jobs[3].ImportJobId);
            db.ImportJobErrors.AddRange(
                new ImportJobError { ImportJobId = oldCompleted, RowNumber = 2, Message = "a" },
                new ImportJobError { ImportJobId = oldCompleted, RowNumber = 3, Message = "b" },
                new ImportJobError { ImportJobId = oldFailed, RowNumber = 2, Message = "c" },
                new ImportJobError { ImportJobId = recent, RowNumber = 2, Message = "d" });
            await db.SaveChangesAsync();
        }

        using (var scope = factory.Services.CreateScope())
        {
            var (jobs, errors) = await scope.ServiceProvider.GetRequiredService<ExpiredTokenPurger>().PurgeFinishedImportsAsync(now);
            Assert.Equal(2, jobs);
            Assert.Equal(3, errors);

            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(new[] { recent, stuck }.Order(), (await db.ImportJobs.Select(j => j.ImportJobId).ToListAsync()).Order());
            Assert.Equal(recent, await db.ImportJobErrors.Select(e => e.ImportJobId).SingleAsync());
        }
    }

    private static RefreshToken Token(Guid sessionId, string seed, DateTime expiresAt, DateTime? usedAt = null) => new()
    {
        RefreshTokenId = Guid.NewGuid(),
        SessionId = sessionId,
        TokenHash = Hash(seed),
        CreatedAt = expiresAt.AddHours(-12),
        ExpiresAt = expiresAt,
        UsedAt = usedAt,
    };

    private static string Hash(string seed) =>
        Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(seed))).ToLowerInvariant();
}
