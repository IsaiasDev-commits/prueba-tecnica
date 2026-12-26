namespace InternetCash.Domain.Entities;

/// <summary>
/// Registro de auditoría, de solo inserción (un trigger impide modificarlo o borrarlo). Nunca contiene contraseñas,
/// hashes ni tokens.
/// </summary>
public class AuditLog
{
    public long AuditLogId { get; set; }
    public DateTime OccurredAt { get; set; }
    /// <summary>Usuario que realizó la acción (null si fue anónima, p. ej. un login fallido).</summary>
    public int? UserId { get; set; }
    public string Action { get; set; } = string.Empty;
    public string EntityType { get; set; } = string.Empty;
    public string? EntityId { get; set; }
    /// <summary>JSON con los cambios o datos del evento.</summary>
    public string? Details { get; set; }
    public string? IpAddress { get; set; }
    public string? CorrelationId { get; set; }

    /// <summary>
    /// Evento explícito (procedimientos almacenados y autenticación). Fecha, IP y correlación las completa la
    /// persistencia al guardar; <paramref name="actorId"/> solo se indica si difiere del usuario autenticado.
    /// </summary>
    public static AuditLog Event(string action, string entityType, object? entityId, string? details = null, int? actorId = null) => new()
    {
        Action = action,
        EntityType = entityType,
        EntityId = entityId?.ToString(),
        Details = details,
        UserId = actorId,
    };
}
