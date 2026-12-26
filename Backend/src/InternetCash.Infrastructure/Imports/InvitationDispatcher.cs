using InternetCash.Application.Abstractions;
using InternetCash.Application.Imports;
using InternetCash.Infrastructure.Services.Email;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace InternetCash.Infrastructure.Imports;

/// <summary>
/// Envía las invitaciones de los usuarios cargados en lote. Cola persistente: un reinicio no pierde correos, y un fallo
/// del SMTP se reintenta más tarde (1 min, 5 min, 30 min, 2 h) hasta <see cref="ImportOptions.InvitationMaxAttempts"/>.
/// </summary>
public sealed class InvitationDispatcher(
    IServiceScopeFactory scopes,
    ImportSignals signals,
    IEmailTransport transport,
    IClock clock,
    ILogger<InvitationDispatcher> logger) : BackgroundService
{
    private const int BatchSize = 20;
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan ClaimTimeout = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(30);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Yield();
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (await SendBatchAsync(stoppingToken) == 0) await signals.Invitations.WaitAsync(PollInterval, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error en el envío de invitaciones");
                await Task.Delay(PollInterval, stoppingToken);
            }
        }
    }

    private async Task<int> SendBatchAsync(CancellationToken ct)
    {
        IReadOnlyList<int> ids;
        await using (var scope = scopes.CreateAsyncScope())
        {
            var now = clock.UtcNow;
            ids = await scope.ServiceProvider.GetRequiredService<IImportJobQueue>().ClaimInvitationsAsync(BatchSize, now, now - ClaimTimeout, ct);
        }
        foreach (var id in ids)
        {
            await using var scope = scopes.CreateAsyncScope();
            var invitations = scope.ServiceProvider.GetRequiredService<InvitationService>();
            var email = await invitations.PrepareAsync(id, ct);
            if (email is null) continue;
            try
            {
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(SendTimeout);
                await transport.SendAsync(new EmailMessage(email.To, email.Subject, email.HtmlBody), timeout.Token);
                await invitations.MarkSentAsync(id, ct);
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                // Sin el destinatario: el id localiza la invitación (y su correo) en la base, sin datos personales en el log.
                logger.LogWarning("No se pudo enviar la invitación {InvitationId}: {Error}", id, ex.Message);
                await invitations.MarkFailedAsync(id, ex.Message, ct);
            }
        }
        return ids.Count;
    }
}
