namespace InternetCash.Application.Abstractions;

/// <summary>
/// Actor de las operaciones en segundo plano (no hay petición HTTP): quien encoló la importación. La auditoría lo usa
/// cuando no hay usuario autenticado.
/// </summary>
public sealed class ActorOverride
{
    public int? UserId { get; set; }
    public string? CorrelationId { get; set; }
}
