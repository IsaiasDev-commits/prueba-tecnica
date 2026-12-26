using InternetCash.Application.Dtos.Payments;
using InternetCash.Infrastructure.Services.Documents;
using UglyToad.PdfPig;

namespace InternetCash.Tests;

/// <summary>Comprobante de pago en PDF (fase 8): se abre con un lector independiente y contiene los datos del pago.</summary>
public class ReceiptRendererTests
{
    private static PaymentReceipt Receipt(DateTime? voidedAt = null, string? voidReason = null) => new(
        "InternetCash S.A.", 123, new DateTime(2026, 12, 15, 9, 30, 0), "Ana Núñez (Pérez)", "0912345678", 50, "Hogar 100",
        100, "Tarjeta de crédito", "Mensualidad de diciembre", 1234.5m, "Caja 1", "Cajero Uno", new DateTime(2026, 12, 15, 10, 0, 0),
        voidedAt, voidReason);

    private static string Text(byte[] pdf)
    {
        using var doc = PdfDocument.Open(pdf);
        Assert.Equal(1, doc.NumberOfPages);
        return string.Join(" ", doc.GetPage(1).GetWords().Select(w => w.Text));
    }

    [Fact]
    public void The_receipt_is_a_valid_pdf_with_the_payment_data_and_spanish_characters()
    {
        var pdf = new PdfReceiptRenderer().Render(Receipt());

        Assert.StartsWith("%PDF-1.4", System.Text.Encoding.ASCII.GetString(pdf, 0, 8));
        var text = Text(pdf);
        foreach (var expected in new[]
                 {
                     "InternetCash S.A.", "N.º 000123", "Comprobante de pago", "15/12/2026 09:30", "Ana Núñez (Pérez)", "0912345678",
                     "N.º 50", "Hogar 100 (100 Mbps)", "Tarjeta de crédito", "Mensualidad de diciembre", "Caja 1", "Cajero Uno",
                     "$1.234,50",
                 })
            Assert.Contains(expected, text);
        Assert.DoesNotContain("ANULADO", text);
    }

    [Fact]
    public void A_voided_payment_is_marked_with_date_and_reason()
    {
        var text = Text(new PdfReceiptRenderer().Render(Receipt(new DateTime(2026, 12, 16, 8, 0, 0), "Cobro duplicado")));

        Assert.Contains("ANULADO", text);
        Assert.Contains("16/12/2026 08:00", text);
        Assert.Contains("Motivo: Cobro duplicado", text);
    }

    [Theory]
    [InlineData(0, "$0,00")]
    [InlineData(25.5, "$25,50")]
    [InlineData(1234567.891, "$1.234.567,89")]
    public void Amounts_use_the_local_format(double amount, string expected) =>
        Assert.Equal(expected, PdfReceiptRenderer.Money((decimal)amount));

    [Fact]
    public void Characters_outside_winansi_do_not_break_the_document()
    {
        var pdf = new PdfReceiptRenderer().Render(Receipt() with { ClientName = "Zoë 李 \\ (x)" });
        Assert.Contains("Zoë ? \\ (x)", Text(pdf));
    }
}
