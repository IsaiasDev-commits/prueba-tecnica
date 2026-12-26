namespace InternetCash.Application.Dtos.Payments;

public record CreatePaymentRequest(int TurnId, int ContractId, decimal? Amount, int? MethodPaymentId, string? Reference);
