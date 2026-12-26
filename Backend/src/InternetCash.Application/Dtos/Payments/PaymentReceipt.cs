namespace InternetCash.Application.Dtos.Payments;

/// <summary>Datos del comprobante de un pago. Las fechas ya están en la hora local del negocio.</summary>
public record PaymentReceipt(
    string CompanyName, int PaymentId, DateTime PaidAt, string ClientName, string ClientIdentification,
    int ContractId, string ServiceName, int SpeedMbps, string MethodDescription, string? Reference, decimal Amount,
    string? CashDescription, string CashierName, DateTime IssuedAt, DateTime? VoidedAt, string? VoidReason);
