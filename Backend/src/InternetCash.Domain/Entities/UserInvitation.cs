namespace InternetCash.Domain.Entities;

/// <summary>
/// Pendiente de enviar el correo "establezca su contraseña". Se guarda en la misma transacción que el usuario;
/// el token se genera solo al enviar, así que nunca hay un secreto en claro en la base de datos.
/// </summary>
public class UserInvitation
{
    public int UserInvitationId { get; set; }
    public int UserId { get; set; }
    public User? User { get; set; }
    public string Status { get; set; } = InvitationStatuses.Pending;
    public DateTime CreatedAt { get; set; }
    public DateTime? NextAttemptAt { get; set; }
    /// <summary>Reservada por un despachador (evita envíos dobles con varias instancias).</summary>
    public DateTime? ClaimedAt { get; set; }
    public int Attempts { get; set; }
    public DateTime? SentAt { get; set; }
    public string? LastError { get; set; }

    public static UserInvitation For(User user, DateTime now) => new() { User = user, CreatedAt = now };
}
