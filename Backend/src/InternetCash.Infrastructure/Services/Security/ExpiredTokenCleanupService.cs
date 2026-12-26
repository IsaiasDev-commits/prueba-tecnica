using InternetCash.Application.Abstractions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace InternetCash.Infrastructure.Services.Security;

/// <summary>Ejecuta <see cref="ExpiredTokenPurger"/> (tokens y cargas terminadas) al arrancar y después cada hora.</summary>
public sealed class ExpiredTokenCleanupService(IServiceScopeFactory scopes, IClock clock, ILogger<ExpiredTokenCleanupService> logger)
    : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromHours(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Yield();
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var purger = scope.ServiceProvider.GetRequiredService<ExpiredTokenPurger>();
                var (refresh, resets) = await purger.PurgeAsync(clock.UtcNow, stoppingToken);
                if (refresh + resets > 0)
                    logger.LogInformation("Tokens caducados borrados: {Refresh} de refresco y {Resets} de recuperación", refresh, resets);
                var (jobs, errors) = await purger.PurgeFinishedImportsAsync(clock.UtcNow, stoppingToken);
                if (jobs > 0)
                    logger.LogInformation("Cargas masivas terminadas borradas por retención: {Jobs} trabajos y {Errors} filas rechazadas", jobs, errors);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                // La base puede no estar lista todavía (arranque) o no estar disponible: se reintenta en el próximo ciclo.
                logger.LogWarning("No se pudieron borrar los tokens caducados: {Error}", ex.Message);
            }
            try { await Task.Delay(Interval, stoppingToken); }
            catch (OperationCanceledException) { return; }
        }
    }
}
