namespace InternetCash.Application.Dtos.Payments;

public record PaymentDto(
    int PaymentId, DateTime PaymentDate, int ClientId, string ClientName, int ContractId,
    decimal Amount, int MethodPaymentId, string MethodPaymentDescription, int UserCashierId, string? Reference,
    DateTime? VoidedAt = null, int? VoidedBy = null, string? VoidReason = null);
