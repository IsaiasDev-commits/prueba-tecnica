using InternetCash.Application.Dtos.Auth;
using InternetCash.Application.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace InternetCash.Infrastructure.Services.Email;

/// <summary>Procesa cada solicitud en su propio ámbito de dependencias (DbContext nuevo).</summary>
public sealed class PasswordResetProcessor(PasswordResetQueue queue, IServiceScopeFactory scopes, ILogger<PasswordResetProcessor> logger)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var email in queue.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<AuthAppService>()
                    .ForgotPasswordAsync(new ForgotPasswordRequest(email), stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "No se pudo procesar la recuperación de contraseña para {To}", EmailAddressMasking.Mask(email));
            }
        }
    }
}
