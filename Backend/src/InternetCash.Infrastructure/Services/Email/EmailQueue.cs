using System.Threading.Channels;
using InternetCash.Application.Abstractions;
using Microsoft.Extensions.Logging;

namespace InternetCash.Infrastructure.Services.Email;

/// <summary>
/// Implementación de <see cref="IEmailSender"/> que encola el correo y vuelve de inmediato: la petición
/// no espera al servidor SMTP ni conoce su resultado, así que ni el tiempo de respuesta ni un fallo de envío revelan si
/// el destinatario existe. Lo envía <see cref="EmailDispatcher"/>.
/// </summary>
/// <remarks>
/// La cola está en memoria: un reinicio de la API pierde los correos pendientes. Para la recuperación de contraseña es
/// aceptable (el usuario vuelve a pedir el enlace); si se añaden correos que no pueden perderse, la cola debe ser
/// persistente (tabla de trabajos, como las cargas masivas).
/// </remarks>
public sealed class EmailQueue(ILogger<EmailQueue> logger) : IEmailSender
{
    public const int Capacity = 1000;

    // Wait y no DropWrite: con DropWrite, TryWrite devuelve true aunque descarte el elemento y el aviso de cola llena
    // nunca se registraba. TryWrite no espera: con la cola llena devuelve false.
    private readonly Channel<EmailMessage> _channel = Channel.CreateBounded<EmailMessage>(
        new BoundedChannelOptions(Capacity) { FullMode = BoundedChannelFullMode.Wait, SingleReader = true });

    public ChannelReader<EmailMessage> Reader => _channel.Reader;

    public Task SendAsync(string to, string subject, string htmlBody, CancellationToken ct = default)
    {
        if (!_channel.Writer.TryWrite(new EmailMessage(to, subject, htmlBody)))
            logger.LogError("Cola de correo llena ({Capacity}); se descarta el correo '{Subject}'", Capacity, subject);
        return Task.CompletedTask;
    }
}
