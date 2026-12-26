using InternetCash.Infrastructure.Persistence;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace InternetCash.Api.Infrastructure;

/// <summary>Disponibilidad de SQL Server: abre conexión y ejecuta una consulta trivial.</summary>
public sealed class DatabaseHealthCheck(AppDbContext db) : IHealthCheck
{
    public const string Name = "sqlserver";

    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        try
        {
            return await db.Database.CanConnectAsync(ct)
                ? HealthCheckResult.Healthy()
                : HealthCheckResult.Unhealthy("No se pudo conectar con la base de datos.");
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // El detalle va al log del servicio de health checks, no a la respuesta HTTP.
            return HealthCheckResult.Unhealthy("No se pudo conectar con la base de datos.", ex);
        }
    }
}
