namespace InternetCash.Application.Dtos.Cashes;

/// <summary>Cierre con arqueo: efectivo contado en la caja y, si no cuadra con el esperado, la explicación.</summary>
public record CloseCashRequest(decimal? DeclaredCash, string? Note = null);
