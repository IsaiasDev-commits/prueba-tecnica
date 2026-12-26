using InternetCash.Domain.Exceptions;

namespace InternetCash.Domain.Entities;

public class Payment : ISoftDelete
{
    public int PaymentId { get; set; }
    public DateTime PaymentDate { get; set; }
    public int ClientId { get; set; }
    public Client? Client { get; set; }
    public int ContractId { get; set; }
    public Contract? Contract { get; set; }
    public decimal Amount { get; set; }
    public int MethodPaymentId { get; set; }
    public MethodPayment? MethodPayment { get; set; }
    public int UserCashierId { get; set; }
    public string? Reference { get; set; }
    /// <summary>Sesión de caja en la que se cobró (null en pagos registrados antes de existir las sesiones de caja).</summary>
    public int? CashSessionId { get; set; }
    public CashSession? CashSession { get; set; }
    public bool IsDeleted { get; set; }

    /// <summary>Clave enviada por el cliente en <c>Idempotency-Key</c>: única por cajero.</summary>
    public string? IdempotencyKey { get; set; }
    /// <summary>SHA-256 de la solicitud original: la misma clave con otro contenido es un conflicto.</summary>
    public byte[]? RequestHash { get; set; }

    public DateTime? VoidedAt { get; set; }
    public int? VoidedBy { get; set; }
    public string? VoidReason { get; set; }

    public bool IsVoided => VoidedAt is not null;

    /// <summary>
    /// Anula el pago dejando constancia de quién, cuándo y por qué. Un pago anulado deja de contar en listados e
    /// indicadores (borrado lógico) pero se conserva para auditoría.
    /// </summary>
    public void Void(int userId, string? reason, DateTime utcNow)
    {
        if (IsVoided || IsDeleted) throw new ConflictException("El pago ya fue anulado.");
        var text = reason?.Trim();
        if (string.IsNullOrEmpty(text))
            throw new ValidationException("reason", "Indique el motivo de la anulación.");
        if (text.Length > FieldLengths.Payments.VoidReason)
            throw new ValidationException("reason", $"El motivo no puede superar {FieldLengths.Payments.VoidReason} caracteres.");
        VoidedAt = utcNow;
        VoidedBy = userId;
        VoidReason = text;
        IsDeleted = true;
    }
}
