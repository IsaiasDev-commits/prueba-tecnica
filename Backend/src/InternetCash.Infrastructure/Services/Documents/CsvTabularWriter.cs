using System.Globalization;
using System.Text;
using InternetCash.Application.Abstractions;

namespace InternetCash.Infrastructure.Services.Documents;

/// <summary>
/// CSV para Excel en español: UTF-8 con BOM (acentos correctos al abrirlo), separador <c>;</c>, fin de línea CRLF y
/// números con punto decimal invariante. Los textos que empiezan como fórmula (<c>= + - @</c>) se prefijan con un
/// apóstrofo para que la hoja no los ejecute (inyección de fórmulas, CWE-1236).
/// </summary>
public sealed class CsvTabularWriter : ITabularWriter
{
    private const char Separator = ';';

    public string Format => "csv";
    public string ContentType => "text/csv";
    public string Extension => "csv";

    public async Task<int> WriteAsync(Stream output, string title, IReadOnlyList<ReportColumn> columns, IAsyncEnumerable<object?[]> rows,
        CancellationToken ct = default)
    {
        await using var writer = new StreamWriter(output, new UTF8Encoding(encoderShouldEmitUTF8Identifier: true), 64 * 1024, leaveOpen: true)
        {
            NewLine = "\r\n",
        };
        await writer.WriteLineAsync(string.Join(Separator, columns.Select(c => Quote(c.Header))));
        var count = 0;
        var line = new StringBuilder();
        await foreach (var row in rows.WithCancellation(ct))
        {
            line.Clear();
            for (var i = 0; i < columns.Count; i++)
            {
                if (i > 0) line.Append(Separator);
                line.Append(Cell(row[i], columns[i].Kind));
            }
            await writer.WriteLineAsync(line, ct);
            count++;
        }
        await writer.FlushAsync(ct);
        return count;
    }

    private static string Cell(object? value, ReportColumnKind kind) => value switch
    {
        null => string.Empty,
        decimal d when kind == ReportColumnKind.Money => d.ToString("0.00", CultureInfo.InvariantCulture),
        IFormattable f when kind == ReportColumnKind.Integer => f.ToString(null, CultureInfo.InvariantCulture),
        DateTime dt => dt.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture),
        DateOnly day => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        _ => Quote(Convert.ToString(value, CultureInfo.InvariantCulture) ?? string.Empty),
    };

    /// <summary>Neutraliza fórmulas y entrecomilla cuando el texto contiene separador, comillas o saltos de línea.</summary>
    public static string Quote(string text)
    {
        if (text.Length > 0 && text[0] is '=' or '+' or '-' or '@' or '\t' or '\r') text = "'" + text;
        return text.IndexOfAny([Separator, '"', '\r', '\n']) >= 0 ? $"\"{text.Replace("\"", "\"\"")}\"" : text;
    }
}
