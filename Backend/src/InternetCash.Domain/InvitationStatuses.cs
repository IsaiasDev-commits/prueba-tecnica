namespace InternetCash.Domain;

/// <summary>Estados de una invitación (correo para establecer la contraseña de un usuario cargado en lote).</summary>
public static class InvitationStatuses
{
    public const string Pending = "Pending";
    public const string Sent = "Sent";
    public const string Failed = "Failed";
    /// <summary>El usuario ya no la necesita (eliminado, inactivo o con contraseña establecida).</summary>
    public const string Cancelled = "Cancelled";
}
