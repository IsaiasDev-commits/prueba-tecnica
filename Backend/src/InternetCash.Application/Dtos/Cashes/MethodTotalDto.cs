namespace InternetCash.Application.Dtos.Cashes;

/// <summary>Cobros de una forma de pago (sin pagos anulados).</summary>
public record MethodTotalDto(int MethodPaymentId, string Description, int Count, decimal Amount);
