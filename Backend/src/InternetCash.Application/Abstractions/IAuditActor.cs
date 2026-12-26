namespace InternetCash.Application.Abstractions;

/// <summary>Quién, desde dónde y en qué petición: datos que la auditoría añade a cada registro.</summary>
public interface IAuditActor
{
    /// <summary>Usuario autenticado, o null en peticiones anónimas y procesos en segundo plano.</summary>
    int? UserId { get; }
    string? IpAddress { get; }
    string? CorrelationId { get; }
}
