namespace InternetCash.Application.Dtos.Cashes;

public record CashSessionDto(int CashSessionId, int CashId, string CashDescription, int UserId, DateTime StartDate, decimal OpeningAmount);
