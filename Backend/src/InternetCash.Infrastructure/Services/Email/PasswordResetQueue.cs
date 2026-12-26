using System.Threading.Channels;
using InternetCash.Application.Abstractions;
using Microsoft.Extensions.Logging;

namespace InternetCash.Infrastructure.Services.Email;

/// <summary>Cola en memoria de solicitudes de recuperación (misma limitación que <see cref="EmailQueue"/>).</summary>
public sealed class PasswordResetQueue(ILogger<PasswordResetQueue> logger) : IPasswordResetQueue
{
    public const int Capacity = 1000;

    // Wait y no DropWrite: con DropWrite, TryWrite devuelve true aunque descarte el elemento y el aviso de cola llena
    // nunca se registraba. TryWrite no espera: con la cola llena devuelve false.
    private readonly Channel<string> _channel = Channel.CreateBounded<string>(
        new BoundedChannelOptions(Capacity) { FullMode = BoundedChannelFullMode.Wait, SingleReader = true });

    public ChannelReader<string> Reader => _channel.Reader;

    public void Enqueue(string email)
    {
        if (!_channel.Writer.TryWrite(email))
            logger.LogError("Cola de recuperación de contraseña llena ({Capacity}); se descarta una solicitud", Capacity);
    }
}
