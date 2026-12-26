namespace InternetCash.Application.Dtos.Payments;

/// <summary>Pago registrado; <see cref="Replayed"/> indica que se devolvió el de una solicitud idéntica anterior.</summary>
public record PaymentResult(PaymentDto Payment, bool Replayed);
