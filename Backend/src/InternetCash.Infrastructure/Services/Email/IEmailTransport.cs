namespace InternetCash.Infrastructure.Services.Email;

/// <summary>Envío efectivo de un correo (SMTP). Lo usa el despachador en segundo plano, nunca una petición HTTP.</summary>
public interface IEmailTransport
{
    Task SendAsync(EmailMessage message, CancellationToken ct);
}
