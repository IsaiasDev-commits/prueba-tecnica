using System.Collections.Concurrent;
using InternetCash.Infrastructure.Services.Email;
using Microsoft.Extensions.Logging;

namespace InternetCash.Tests;

/// <summary>
/// Los logs del correo no contienen el destinatario, ni siquiera enmascarado: antes se registraba la primera letra y
/// el dominio completo, que puede identificar a una organización pequeña. Para diagnosticar basta el asunto, el id de la
/// invitación y el error del servidor SMTP.
/// </summary>
public class EmailLogPrivacyTests
{
    private const string Recipient = "maria.perez@cooperativa-ejemplo.ec";

    private static void AssertNoRecipient(CapturingLogger logger)
    {
        Assert.NotEmpty(logger.Lines);
        Assert.All(logger.Lines, line =>
        {
            Assert.DoesNotContain("cooperativa-ejemplo", line, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("maria", line, StringComparison.OrdinalIgnoreCase);
        });
    }

    [Fact]
    public async Task Full_email_queue_logs_the_drop_without_the_recipient()
    {
        var logger = new CapturingLogger();
        var queue = new EmailQueue(logger.For<EmailQueue>());
        for (var i = 0; i <= EmailQueue.Capacity; i++)
            await queue.SendAsync(Recipient, "Recuperación de contraseña", "<p>x</p>");

        AssertNoRecipient(logger);
    }

    [Fact]
    public void Full_password_reset_queue_logs_the_drop_without_the_email()
    {
        var logger = new CapturingLogger();
        var queue = new PasswordResetQueue(logger.For<PasswordResetQueue>());
        for (var i = 0; i <= PasswordResetQueue.Capacity; i++)
            queue.Enqueue(Recipient);

        AssertNoRecipient(logger);
    }

    [Fact]
    public async Task Dispatcher_logs_retries_and_delivery_without_the_recipient()
    {
        var logger = new CapturingLogger();
        var queue = new EmailQueue(logger.For<EmailQueue>());
        var transport = new FailsOnceTransport();
        using var dispatcher = new EmailDispatcher(queue, transport, logger.For<EmailDispatcher>());

        await dispatcher.StartAsync(CancellationToken.None);
        await queue.SendAsync(Recipient, "Recuperación de contraseña", "<p>x</p>");
        await transport.Delivered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        await dispatcher.StopAsync(CancellationToken.None);

        Assert.Contains(logger.Lines, l => l.Contains("intento 1", StringComparison.Ordinal)); // el reintento se registró
        AssertNoRecipient(logger);
    }

    private sealed class FailsOnceTransport : IEmailTransport
    {
        private int _calls;
        public TaskCompletionSource Delivered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public Task SendAsync(EmailMessage message, CancellationToken ct)
        {
            if (Interlocked.Increment(ref _calls) == 1) throw new InvalidOperationException("SMTP no disponible");
            Delivered.TrySetResult();
            return Task.CompletedTask;
        }
    }

    private sealed class CapturingLogger
    {
        private readonly ConcurrentQueue<string> _lines = new();
        public IReadOnlyCollection<string> Lines => _lines;
        public ILogger<T> For<T>() => new Typed<T>(_lines);

        private sealed class Typed<T>(ConcurrentQueue<string> lines) : ILogger<T>
        {
            public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
            public bool IsEnabled(LogLevel logLevel) => true;

            public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
                Func<TState, Exception?, string> formatter) =>
                lines.Enqueue($"{formatter(state, exception)} {exception?.Message}");
        }
    }
}
