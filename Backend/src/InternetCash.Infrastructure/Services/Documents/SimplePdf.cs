using System.Globalization;
using System.Text;

namespace InternetCash.Infrastructure.Services.Documents;

/// <summary>
/// Generador mínimo de PDF 1.4 de una página: texto con las fuentes estándar Helvetica y Helvetica-Bold (codificación
/// WinAnsi, que cubre los caracteres del español), líneas y rectángulos rellenos. Suficiente para un comprobante y sin
/// dependencias de terceros (licencias, tamaño de la imagen). Coordenadas en puntos desde la esquina inferior
/// izquierda, como en PDF.
/// </summary>
internal sealed class SimplePdf
{
    private readonly StringBuilder _content = new();

    public SimplePdf(double width, double height)
    {
        Width = width;
        Height = height;
    }

    public double Width { get; }
    public double Height { get; }

    public void Text(double x, double y, string text, double size = 10, bool bold = false, (double R, double G, double B)? color = null)
    {
        var (r, g, b) = color ?? (0.06, 0.09, 0.16);
        _content.Append(Inv($"BT {r:0.###} {g:0.###} {b:0.###} rg /{(bold ? "F2" : "F1")} {size:0.##} Tf {x:0.##} {y:0.##} Td ("))
            .Append(Escape(text)).Append(") Tj ET\n");
    }

    /// <summary>Texto alineado a la derecha en <paramref name="right"/> (ancho calculado con las métricas de Helvetica).</summary>
    public void TextRight(double right, double y, string text, double size = 10, bool bold = false, (double R, double G, double B)? color = null) =>
        Text(right - TextWidth(text, size, bold), y, text, size, bold, color);

    public void Line(double x1, double y1, double x2, double y2, double width = 0.75, double gray = 0.8) =>
        _content.Append(Inv($"q {gray:0.###} G {width:0.##} w {x1:0.##} {y1:0.##} m {x2:0.##} {y2:0.##} l S Q\n"));

    public void Rect(double x, double y, double w, double h, (double R, double G, double B) fill) =>
        _content.Append(Inv($"q {fill.R:0.###} {fill.G:0.###} {fill.B:0.###} rg {x:0.##} {y:0.##} {w:0.##} {h:0.##} re f Q\n"));

    /// <summary>Corta un texto en líneas que caben en <paramref name="maxWidth"/> puntos.</summary>
    public static IEnumerable<string> Wrap(string text, double maxWidth, double size, bool bold = false)
    {
        var line = new StringBuilder();
        foreach (var word in text.Split(' ', StringSplitOptions.RemoveEmptyEntries))
        {
            var candidate = line.Length == 0 ? word : line + " " + word;
            if (line.Length > 0 && TextWidth(candidate, size, bold) > maxWidth)
            {
                yield return line.ToString();
                line.Clear().Append(word);
            }
            else
            {
                line.Clear().Append(candidate);
            }
        }
        if (line.Length > 0) yield return line.ToString();
    }

    public byte[] ToBytes(string title)
    {
        var content = Encode(_content.ToString());
        var objects = new List<byte[]>
        {
            Ascii("<< /Type /Catalog /Pages 2 0 R >>"),
            Ascii("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
            Ascii(Inv($"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {Width:0.##} {Height:0.##}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>")),
            Ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"),
            Ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"),
            Concat(Ascii($"<< /Length {content.Length} >>\nstream\n"), content, Ascii("\nendstream")),
            Concat(Ascii("<< /Title ("), Encode(Escape(title)), Ascii(") /Producer (InternetCash) >>")),
        };

        using var pdf = new MemoryStream();
        Write(pdf, Ascii("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n"));
        var offsets = new List<long>();
        for (var i = 0; i < objects.Count; i++)
        {
            offsets.Add(pdf.Position);
            Write(pdf, Ascii($"{i + 1} 0 obj\n"));
            Write(pdf, objects[i]);
            Write(pdf, Ascii("\nendobj\n"));
        }
        var xref = pdf.Position;
        var table = new StringBuilder($"xref\n0 {objects.Count + 1}\n0000000000 65535 f \n");
        foreach (var offset in offsets) table.Append(offset.ToString("D10", CultureInfo.InvariantCulture)).Append(" 00000 n \n");
        table.Append($"trailer\n<< /Size {objects.Count + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n{xref}\n%%EOF\n");
        Write(pdf, Ascii(table.ToString()));
        return pdf.ToArray();
    }

    /// <summary>Ancho aproximado del texto con las métricas estándar de Helvetica (en milésimas de em).</summary>
    public static double TextWidth(string text, double size, bool bold = false) =>
        text.Sum(c => (double)Advance(c, bold)) * size / 1000;

    private static int Advance(char c, bool bold) => c switch
    {
        ' ' => 278,
        '.' or ',' or ':' or ';' => bold ? 333 : 278,
        'i' or 'j' or 'l' or 'í' => bold ? 278 : 222,
        'f' or 't' or 'I' or '!' or '|' => bold ? 333 : 278,
        'r' => bold ? 389 : 333,
        '(' or ')' or '-' or '/' => 333,
        'm' or 'M' => 833,
        'w' => bold ? 778 : 722,
        'W' => 944,
        >= '0' and <= '9' => 556,
        '$' or '#' => 556,
        >= 'A' and <= 'Z' or 'Ñ' or 'Á' or 'É' or 'Í' or 'Ó' or 'Ú' => bold ? 722 : 667,
        _ => bold ? 611 : 556,
    };

    /// <summary>WinAnsi coincide con Latin-1 en los caracteres del español; los demás se sustituyen por «?».</summary>
    private static byte[] Encode(string text) => text.Select(c => c <= '\u00ff' ? (byte)c : (byte)'?').ToArray();

    private static byte[] Ascii(string text) => Encode(text);

    private static byte[] Concat(params byte[][] parts) => parts.SelectMany(p => p).ToArray();

    private static string Escape(string text) =>
        text.Replace("\\", "\\\\").Replace("(", "\\(").Replace(")", "\\)").Replace("\r", " ").Replace("\n", " ");

    private static string Inv(FormattableString s) => s.ToString(CultureInfo.InvariantCulture);

    private static void Write(Stream stream, byte[] bytes) => stream.Write(bytes, 0, bytes.Length);
}
