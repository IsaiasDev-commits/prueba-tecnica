using InternetCash.Application.Dtos.Payments;

namespace InternetCash.Application.Abstractions;

/// <summary>Genera el documento del comprobante de pago (PDF).</summary>
public interface IReceiptRenderer
{
    byte[] Render(PaymentReceipt receipt);
}
