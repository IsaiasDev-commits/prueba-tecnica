using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace InternetCash.Infrastructure.Services.Email;

/// <summary>Envía los correos encolados, con reintentos. Los destinatarios aparecen enmascarados en los logs.</summary>
public sealed class EmailDispatcher(EmailQueue queue, IEmailTransport transport, ILogger<EmailDispatcher> logger) : BackgroundService
{
    /// <summary>Esperas entre intentos: 3 intentos en total.</summary>
    public static readonly TimeSpan[] RetryDelays = [TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(10)];

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var message in queue.Reader.ReadAllAsync(stoppingToken))
            await SendWithRetriesAsync(message, stoppingToken);
    }

    private async Task SendWithRetriesAsync(EmailMessage message, CancellationToken ct)
    {
        var to = EmailAddressMasking.Mask(message.To);
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await transport.SendAsync(message, ct);
                logger.LogInformation("Correo '{Subject}' enviado a {To}", message.Subject, to);
                return;
            }
            catch (Exception ex) when (ex is not OperationCanceledException && attempt <= RetryDelays.Length)
            {
                logger.LogWarning("Fallo al enviar '{Subject}' a {To} (intento {Attempt}): {Error}", message.Subject, to, attempt, ex.Message);
                await Task.Delay(RetryDelays[attempt - 1], ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "No se pudo enviar '{Subject}' a {To} tras {Attempts} intentos", message.Subject, to, attempt);
                return;
            }
        }
    }
}
