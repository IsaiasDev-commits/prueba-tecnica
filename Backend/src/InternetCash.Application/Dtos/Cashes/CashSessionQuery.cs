namespace InternetCash.Application.Dtos.Cashes;

/// <summary>
/// Filtro del historial de arqueos. <c>From</c>/<c>To</c> son días de negocio (zona configurada) de la apertura;
/// <c>Status</c> es uno de <see cref="CashSessionStatuses"/>.
/// </summary>
public record CashSessionQuery(DateOnly? From = null, DateOnly? To = null, int? CashId = null, int? UserId = null,
    string? Status = null, int Page = 1, int PageSize = 20);
