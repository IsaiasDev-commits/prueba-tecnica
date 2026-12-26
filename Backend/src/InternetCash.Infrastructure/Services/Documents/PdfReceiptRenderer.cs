using System.Globalization;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Payments;

namespace InternetCash.Infrastructure.Services.Documents;

/// <summary>Comprobante de pago en PDF (tamaño A5). Un pago anulado se emite marcado como ANULADO, con fecha y motivo.</summary>
public class PdfReceiptRenderer : IReceiptRenderer
{
    private const double Margin = 36;
    private static readonly (double, double, double) Navy = (0.06, 0.09, 0.16);
    private static readonly (double, double, double) Muted = (0.28, 0.33, 0.41);
    private static readonly (double, double, double) Teal = (0.06, 0.46, 0.43);
    private static readonly (double, double, double) Red = (0.73, 0.11, 0.11);

    /// <summary>Formato de importes del negocio (Ecuador): punto de miles y coma decimal, sin depender de ICU.</summary>
    private static readonly NumberFormatInfo MoneyFormat = new() { NumberDecimalSeparator = ",", NumberGroupSeparator = "." };

    public static string Money(decimal amount) => "$" + amount.ToString("N2", MoneyFormat);

    private static string Date(DateTime value) => value.ToString("dd/MM/yyyy HH:mm", CultureInfo.InvariantCulture);

    public byte[] Render(PaymentReceipt r)
    {
        var pdf = new SimplePdf(420, 595);
        var right = pdf.Width - Margin;
        var y = pdf.Height - Margin;

        pdf.Rect(0, pdf.Height - 6, pdf.Width, 6, Teal);
        pdf.Text(Margin, y - 10, r.CompanyName, 15, bold: true);
        pdf.TextRight(right, y - 10, $"N.º {r.PaymentId:D6}", 11, bold: true, color: Teal);
        pdf.Text(Margin, y - 28, "Comprobante de pago", 11, color: Muted);
        y -= 44;
        pdf.Line(Margin, y, right, y);

        if (r.VoidedAt is { } voidedAt)
        {
            y -= 26;
            pdf.Text(Margin, y, "ANULADO", 18, bold: true, color: Red);
            pdf.TextRight(right, y, $"el {Date(voidedAt)}", 9, color: Red);
            foreach (var line in SimplePdf.Wrap($"Motivo: {r.VoidReason}", right - Margin, 9))
            {
                y -= 13;
                pdf.Text(Margin, y, line, 9, color: Red);
            }
            y -= 8;
            pdf.Line(Margin, y, right, y);
        }

        var rows = new List<(string Label, string Value)>
        {
            ("Fecha de pago", Date(r.PaidAt)),
            ("Cliente", r.ClientName),
            ("Identificación", r.ClientIdentification),
            ("Contrato", $"N.º {r.ContractId}"),
            ("Servicio", $"{r.ServiceName} ({r.SpeedMbps} Mbps)"),
            ("Forma de pago", r.MethodDescription),
        };
        if (!string.IsNullOrWhiteSpace(r.Reference)) rows.Add(("Referencia", r.Reference));
        if (r.CashDescription is not null) rows.Add(("Caja", r.CashDescription));
        rows.Add(("Atendido por", r.CashierName));

        y -= 10;
        const double valueX = Margin + 100;
        foreach (var (label, value) in rows)
        {
            var lines = SimplePdf.Wrap(value, right - valueX, 10).DefaultIfEmpty("—").ToList();
            y -= 18;
            pdf.Text(Margin, y, label, 9, color: Muted);
            pdf.Text(valueX, y, lines[0], 10);
            foreach (var extra in lines.Skip(1))
            {
                y -= 13;
                pdf.Text(valueX, y, extra, 10);
            }
        }

        y -= 22;
        pdf.Rect(Margin, y - 34, right - Margin, 44, (0.94, 0.99, 0.98));
        pdf.Text(Margin + 12, y - 17, "Total pagado", 11, bold: true, color: Teal);
        pdf.TextRight(right - 12, y - 19, Money(r.Amount), 18, bold: true, color: r.VoidedAt is null ? Navy : Red);

        pdf.Line(Margin, Margin + 30, right, Margin + 30);
        var footer = $"Emitido el {Date(r.IssuedAt)}. Este documento acredita el pago registrado en {r.CompanyName}.";
        var fy = Margin + 18;
        foreach (var line in SimplePdf.Wrap(footer, right - Margin, 7.5))
        {
            pdf.Text(Margin, fy, line, 7.5, color: Muted);
            fy -= 10;
        }
        return pdf.ToBytes($"Comprobante de pago {r.PaymentId:D6}");
    }
}
