namespace InternetCash.Application.Dtos.Cashes;

/// <summary>
/// Sesión de caja con su arqueo. <see cref="ExpectedCash"/> es el valor congelado al cerrar con arqueo; en una sesión
/// abierta o cerrada sin arqueo se calcula con los cobros vigentes (fondo inicial + efectivo cobrado).
/// </summary>
public record CashSessionSummaryDto(
    int CashSessionId, int CashId, string CashDescription, int UserId, string Username, string FullName,
    DateTime StartDate, DateTime? EndDate, string Status,
    decimal OpeningAmount, decimal ExpectedCash, decimal? DeclaredCash, decimal? Difference, string? CloseNote,
    int PaymentsCount, decimal PaymentsTotal, IReadOnlyList<MethodTotalDto> ByMethod);
