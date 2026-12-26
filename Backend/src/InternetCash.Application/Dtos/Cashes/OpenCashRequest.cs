namespace InternetCash.Application.Dtos.Cashes;

/// <summary>Apertura de caja. El cuerpo es opcional: sin fondo inicial se abre con 0.</summary>
public record OpenCashRequest(decimal? OpeningAmount = null);
