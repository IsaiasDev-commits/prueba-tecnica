namespace InternetCash.Application.Dtos.Clients;

/// <summary>
/// Un hecho del historial del cliente. <c>Kind</c> es uno de <see cref="ClientHistoryKinds"/>; <c>Title</c> y
/// <c>Detail</c> dependen del tipo (servicio, forma de pago, tipo de atención, referencia, motivo…).
/// <c>RelatedId</c> es el contrato sustituido en un cambio de servicio.
/// </summary>
public class ClientHistoryEventDto
{
    public DateTime OccurredAt { get; set; }
    public string Kind { get; set; } = string.Empty;
    public int? ContractId { get; set; }
    public int? PaymentId { get; set; }
    public int? RelatedId { get; set; }
    public decimal? Amount { get; set; }
    public string? Title { get; set; }
    public string? Detail { get; set; }
    public string? Username { get; set; }
}
