using InternetCash.Application.Abstractions;
using InternetCash.Application.Imports;
using InternetCash.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace InternetCash.Infrastructure.Imports;

/// <summary>
/// Procesa las importaciones en segundo plano con <see cref="ImportOptions.Workers"/> trabajadores. La cola vive en SQL
/// Server: un trabajo encolado antes de un reinicio, o abandonado a medias, se retoma al arrancar.
/// </summary>
public sealed class ImportJobProcessor(
    IServiceScopeFactory scopes,
    ImportSignals signals,
    IClock clock,
    IOptions<ImportOptions> options,
    ILogger<ImportJobProcessor> logger) : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan OrphanAge = TimeSpan.FromHours(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Yield(); // no retrasa el arranque de la API
        try
        {
            await CleanOrphanFilesAsync(stoppingToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "No se pudo limpiar el almacén de importaciones");
        }
        var workers = Math.Max(1, options.Value.Workers);
        await Task.WhenAll(Enumerable.Range(0, workers).Select(_ => WorkAsync(stoppingToken)));
    }

    private async Task WorkAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                if (!await RunNextAsync(ct)) await signals.Jobs.WaitAsync(PollInterval, ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error en el procesador de importaciones");
                await Task.Delay(PollInterval, ct);
            }
        }
    }

    /// <summary>Reserva y ejecuta un trabajo; falso si no había ninguno.</summary>
    private async Task<bool> RunNextAsync(CancellationToken ct)
    {
        Guid? jobId;
        await using (var scope = scopes.CreateAsyncScope())
        {
            var now = clock.UtcNow;
            jobId = await scope.ServiceProvider.GetRequiredService<IImportJobQueue>()
                .ClaimNextJobAsync(now, now.AddSeconds(-options.Value.StaleAfterSeconds), ct);
        }
        if (jobId is null) return false;

        await using var work = scopes.CreateAsyncScope();
        using (logger.BeginScope("CorrelationId:{CorrelationId}", $"import-{jobId}"))
        {
            logger.LogInformation("Procesando la importación {JobId}", jobId);
            await work.ServiceProvider.GetRequiredService<ImportJobRunner>().RunAsync(jobId.Value, ct);
        }
        return true;
    }

    /// <summary>Archivos sin trabajo vivo (p. ej. una subida interrumpida) con más de una hora.</summary>
    private async Task CleanOrphanFilesAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<IAppDbContext>();
        var store = scope.ServiceProvider.GetRequiredService<IImportFileStore>();
        var live = (await db.ImportJobs.AsNoTracking()
            .Where(j => j.Status == ImportJobStatuses.Queued || j.Status == ImportJobStatuses.Running)
            .Select(j => j.StoredFileName).ToListAsync(ct)).ToHashSet();
        var limit = clock.UtcNow - OrphanAge;
        foreach (var (name, lastWrite) in store.List().ToList())
            if (!live.Contains(name) && lastWrite < limit) store.Delete(name);
    }
}
