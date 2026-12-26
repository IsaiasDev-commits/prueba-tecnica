using System.Globalization;
using System.IO.Compression;
using System.Text;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using InternetCash.Application.Abstractions;
using InternetCash.Domain.Exceptions;

namespace InternetCash.Infrastructure.Services.Files;

/// <summary>
/// Lector progresivo de .csv (línea a línea, separador coma o punto y coma) y .xlsx (SAX con <see cref="OpenXmlReader"/>:
/// una fila en memoria cada vez; solo la tabla de cadenas compartidas se carga completa).
/// </summary>
public class SpreadsheetReader : ISpreadsheetReader
{
    /// <summary>Tamaño descomprimido máximo de un .xlsx (defensa ante bombas zip).</summary>
    public const long MaxUncompressedBytes = 512L * 1024 * 1024;
    private const int MaxCompressionRatio = 200;
    private const int MaxZipEntries = 10_000;

    public void Validate(Stream content, string fileName)
    {
        try
        {
            switch (Extension(fileName))
            {
                case ".xlsx": ValidateXlsx(content); break;
                case ".csv": ValidateCsv(content); break;
            }
        }
        finally
        {
            content.Position = 0;
        }
    }

    public IReadOnlyList<string> ReadHeaders(Stream content, string fileName)
    {
        try
        {
            // Normalizadas igual que las claves de las filas: la validación al subir (obligatorias y prohibidas) debe ver
            // «nombres» en «Nombres» y «contrasena» en «Contraseña».
            var first = Extension(fileName) == ".xlsx" ? XlsxRows(content).FirstOrDefault().Cells : CsvRows(content).FirstOrDefault().Cells;
            return (first ?? []).Select(Normalize).ToList();
        }
        catch (Exception ex) when (ex is not AppException)
        {
            throw Unreadable(fileName);
        }
        finally
        {
            content.Position = 0;
        }
    }

    public IEnumerable<SpreadsheetRow> ReadRows(Stream content, string fileName) =>
        TranslateErrors(DataRows(content, fileName), fileName);

    private static IEnumerable<SpreadsheetRow> DataRows(Stream content, string fileName)
    {
        var raw = Extension(fileName) == ".xlsx" ? XlsxRows(content) : CsvRows(content);
        List<string>? headers = null;
        foreach (var (rowNumber, cells) in raw)
        {
            if (headers is null)
            {
                headers = cells.Select(Normalize).ToList();
                continue;
            }
            var values = new Dictionary<string, string>(headers.Count);
            for (var i = 0; i < headers.Count; i++)
                if (headers[i].Length > 0) values[headers[i]] = i < cells.Count ? cells[i].Trim() : string.Empty;
            if (values.Values.Any(v => v.Length > 0)) yield return new SpreadsheetRow(rowNumber, values);
        }
    }

    /// <summary>Un archivo dañado falla durante la lectura: se informa como error de negocio, no como error interno.</summary>
    private static IEnumerable<T> TranslateErrors<T>(IEnumerable<T> source, string fileName)
    {
        using var rows = source.GetEnumerator();
        while (true)
        {
            T current;
            try
            {
                if (!rows.MoveNext()) yield break;
                current = rows.Current;
            }
            catch (Exception ex) when (ex is not AppException)
            {
                throw Unreadable(fileName);
            }
            yield return current;
        }
    }

    private static string Extension(string fileName)
    {
        var extension = Path.GetExtension(fileName).ToLowerInvariant();
        return extension is ".xlsx" or ".csv"
            ? extension
            : throw new BusinessRuleException("Formato no soportado. Use un archivo .xlsx o .csv.");
    }

    private static BusinessRuleException Unreadable(string fileName) => new(Extension(fileName) == ".xlsx"
        ? "No se pudo leer el archivo Excel. Verifique que sea un .xlsx válido."
        : "No se pudo leer el archivo CSV. Verifique que sea texto separado por comas o punto y coma.");

    // ---------- CSV ----------

    private static void ValidateCsv(Stream content)
    {
        var buffer = new byte[8192];
        var read = content.Read(buffer, 0, buffer.Length);
        // Un archivo de texto no contiene bytes nulos; un binario renombrado a .csv sí (p. ej. un .xlsx o un .exe).
        if (Array.IndexOf(buffer, (byte)0, 0, read) >= 0 || (read >= 2 && buffer[0] == 'P' && buffer[1] == 'K'))
            throw new BusinessRuleException("El archivo .csv no es texto. Si es un libro de Excel, use la extensión .xlsx.");
    }

    private static IEnumerable<(int RowNumber, List<string> Cells)> CsvRows(Stream content)
    {
        using var reader = new StreamReader(content, Encoding.UTF8, detectEncodingFromByteOrderMarks: true, leaveOpen: true);
        char? separator = null;
        var lineNumber = 0;
        while (reader.ReadLine() is { } line)
        {
            lineNumber++;
            if (string.IsNullOrWhiteSpace(line)) continue;
            separator ??= line.Count(c => c == ';') > line.Count(c => c == ',') ? ';' : ',';
            yield return (lineNumber, ParseLine(line, separator.Value));
        }
    }

    /// <summary>Parser CSV con soporte de comillas dobles (sin saltos de línea dentro de un campo).</summary>
    private static List<string> ParseLine(string line, char separator)
    {
        var values = new List<string>();
        var current = new StringBuilder();
        var quoted = false;
        for (var i = 0; i < line.Length; i++)
        {
            var c = line[i];
            if (quoted)
            {
                if (c == '"' && i + 1 < line.Length && line[i + 1] == '"') { current.Append('"'); i++; }
                else if (c == '"') quoted = false;
                else current.Append(c);
            }
            else if (c == '"') quoted = true;
            else if (c == separator) { values.Add(current.ToString()); current.Clear(); }
            else current.Append(c);
        }
        values.Add(current.ToString());
        return values;
    }

    // ---------- XLSX ----------

    private static void ValidateXlsx(Stream content)
    {
        Span<byte> signature = stackalloc byte[4];
        if (content.Read(signature) != 4 || signature[0] != 'P' || signature[1] != 'K' || signature[2] != 3 || signature[3] != 4)
            throw new BusinessRuleException("El archivo no es un libro de Excel (.xlsx) válido.");
        content.Position = 0;
        try
        {
            using var zip = new ZipArchive(content, ZipArchiveMode.Read, leaveOpen: true);
            if (zip.Entries.Count > MaxZipEntries) throw new BusinessRuleException("El archivo Excel tiene una estructura no admitida.");
            long total = 0;
            foreach (var entry in zip.Entries)
            {
                total += entry.Length;
                if (entry.CompressedLength > 0 && entry.Length / entry.CompressedLength > MaxCompressionRatio || total > MaxUncompressedBytes)
                    throw new BusinessRuleException("El archivo Excel excede el tamaño descomprimido permitido.");
            }
        }
        catch (InvalidDataException)
        {
            throw new BusinessRuleException("El archivo no es un libro de Excel (.xlsx) válido.");
        }
    }

    private static IEnumerable<(int RowNumber, List<string> Cells)> XlsxRows(Stream content)
    {
        using var document = SpreadsheetDocument.Open(content, false);
        var workbook = document.WorkbookPart ?? throw new BusinessRuleException("El archivo Excel no contiene hojas.");
        var sheet = workbook.Workbook.Sheets?.Elements<Sheet>().FirstOrDefault() ?? throw new BusinessRuleException("El archivo Excel no contiene hojas.");
        var worksheet = (WorksheetPart)workbook.GetPartById(sheet.Id!.Value!);
        var shared = SharedStrings(workbook.SharedStringTablePart);

        using var reader = OpenXmlReader.Create(worksheet);
        var sequential = 0;
        while (reader.Read())
        {
            if (reader.ElementType != typeof(Row) || !reader.IsStartElement) continue;
            var row = (Row)reader.LoadCurrentElement()!;
            var rowNumber = (int?)row.RowIndex?.Value ?? sequential + 1;
            sequential = rowNumber;
            var cells = new List<string>();
            foreach (var cell in row.Elements<Cell>())
            {
                var index = cell.CellReference?.Value is { } reference ? ColumnIndex(reference) : cells.Count;
                while (cells.Count < index) cells.Add(string.Empty);
                cells.Add(CellText(cell, shared));
            }
            if (cells.Any(c => c.Trim().Length > 0)) yield return (rowNumber, cells);
        }
    }

    private static List<string> SharedStrings(SharedStringTablePart? part)
    {
        var strings = new List<string>();
        if (part is null) return strings;
        using var reader = OpenXmlReader.Create(part);
        while (reader.Read())
            if (reader.ElementType == typeof(SharedStringItem) && reader.IsStartElement)
                strings.Add(((SharedStringItem)reader.LoadCurrentElement()!).InnerText);
        return strings;
    }

    private static string CellText(Cell cell, List<string> shared)
    {
        var type = cell.DataType?.Value;
        if (type == CellValues.InlineString) return cell.InlineString?.InnerText ?? string.Empty;
        var raw = cell.CellValue?.Text ?? string.Empty;
        if (type == CellValues.SharedString)
            return int.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out var i) && i < shared.Count ? shared[i] : string.Empty;
        if (type == CellValues.Boolean) return raw == "1" ? "TRUE" : "FALSE";
        return raw;
    }

    /// <summary>"C12" → 2 (base cero).</summary>
    private static int ColumnIndex(string reference)
    {
        var index = 0;
        foreach (var c in reference)
        {
            if (!char.IsLetter(c)) break;
            index = index * 26 + (char.ToUpperInvariant(c) - 'A' + 1);
        }
        return Math.Max(index - 1, 0);
    }

    private static string Normalize(string header)
    {
        var formD = header.Trim().ToLowerInvariant().Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder();
        foreach (var ch in formD)
            if (CharUnicodeInfo.GetUnicodeCategory(ch) != UnicodeCategory.NonSpacingMark && ch != ' ' && ch != '_')
                sb.Append(ch);
        return sb.ToString();
    }
}
