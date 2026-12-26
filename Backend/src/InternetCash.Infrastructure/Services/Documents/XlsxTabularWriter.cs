using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Xml;
using InternetCash.Application.Abstractions;

namespace InternetCash.Infrastructure.Services.Documents;

/// <summary>
/// XLSX mínimo (SpreadsheetML) escrito fila a fila con <see cref="XmlWriter"/> dentro de un ZIP: memoria constante
/// sea cual sea el número de filas. Una hoja con encabezado en negrita, fila fija, autofiltro y anchos por columna;
/// textos en línea (sin tabla de cadenas compartidas), importes con formato <c>#,##0.00</c> y fechas como fechas de
/// Excel. Las celdas de texto nunca son fórmulas, así que no hay inyección posible.
/// </summary>
public sealed class XlsxTabularWriter : ITabularWriter
{
    private const string Main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    private const string Rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    private const string PackageRel = "http://schemas.openxmlformats.org/package/2006/relationships";
    /// <summary>Límite de Excel para el nombre de una hoja.</summary>
    private const int MaxSheetName = 31;

    // Índices de estilo (cellXfs en styles.xml).
    private const int StyleHeader = 1, StyleMoney = 2, StyleDateTime = 3, StyleDate = 4;

    public string Format => "xlsx";
    public string ContentType => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    public string Extension => "xlsx";

    public async Task<int> WriteAsync(Stream output, string title, IReadOnlyList<ReportColumn> columns, IAsyncEnumerable<object?[]> rows,
        CancellationToken ct = default)
    {
        using var zip = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true);
        WriteEntry(zip, "[Content_Types].xml", """
            <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
            <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>
            """);
        WriteEntry(zip, "_rels/.rels", $"""
            <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
            <Relationships xmlns="{PackageRel}"><Relationship Id="rId1" Type="{Rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>
            """);
        WriteEntry(zip, "xl/_rels/workbook.xml.rels", $"""
            <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
            <Relationships xmlns="{PackageRel}"><Relationship Id="rId1" Type="{Rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="{Rel}/styles" Target="styles.xml"/></Relationships>
            """);
        var sheetName = SecurityElement(SheetName(title));
        WriteEntry(zip, "xl/workbook.xml", $"""
            <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
            <workbook xmlns="{Main}" xmlns:r="{Rel}"><sheets><sheet name="{sheetName}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'{sheetName.Replace("'", "''")}'!$A$1:${ColumnName(columns.Count - 1)}$1</definedName></definedNames></workbook>
            """);
        WriteEntry(zip, "xl/styles.xml", $"""
            <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
            <styleSheet xmlns="{Main}"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>
            """);

        var entry = zip.CreateEntry("xl/worksheets/sheet1.xml", CompressionLevel.Fastest);
        await using var stream = entry.Open();
        using var xml = XmlWriter.Create(stream, new XmlWriterSettings { Encoding = new UTF8Encoding(false), CheckCharacters = false });
        xml.WriteStartDocument(standalone: true);
        xml.WriteStartElement("worksheet", Main);
        xml.WriteStartElement("sheetViews");
        xml.WriteStartElement("sheetView");
        xml.WriteAttributeString("workbookViewId", "0");
        xml.WriteStartElement("pane");
        xml.WriteAttributeString("ySplit", "1");
        xml.WriteAttributeString("topLeftCell", "A2");
        xml.WriteAttributeString("activePane", "bottomLeft");
        xml.WriteAttributeString("state", "frozen");
        xml.WriteEndElement();
        xml.WriteEndElement();
        xml.WriteEndElement();
        xml.WriteStartElement("cols");
        for (var i = 0; i < columns.Count; i++)
        {
            xml.WriteStartElement("col");
            xml.WriteAttributeString("min", (i + 1).ToString(CultureInfo.InvariantCulture));
            xml.WriteAttributeString("max", (i + 1).ToString(CultureInfo.InvariantCulture));
            xml.WriteAttributeString("width", columns[i].Width.ToString(CultureInfo.InvariantCulture));
            xml.WriteAttributeString("customWidth", "1");
            xml.WriteEndElement();
        }
        xml.WriteEndElement();

        xml.WriteStartElement("sheetData");
        xml.WriteStartElement("row");
        xml.WriteAttributeString("r", "1");
        for (var i = 0; i < columns.Count; i++) WriteText(xml, i, 1, columns[i].Header, StyleHeader);
        xml.WriteEndElement();
        var count = 0;
        await foreach (var row in rows.WithCancellation(ct))
        {
            var r = count + 2;
            xml.WriteStartElement("row");
            xml.WriteAttributeString("r", r.ToString(CultureInfo.InvariantCulture));
            for (var i = 0; i < columns.Count; i++) WriteCell(xml, i, r, row[i], columns[i].Kind);
            xml.WriteEndElement();
            count++;
        }
        xml.WriteEndElement();
        xml.WriteStartElement("autoFilter");
        xml.WriteAttributeString("ref", $"A1:{ColumnName(columns.Count - 1)}{count + 1}");
        xml.WriteEndElement();
        xml.WriteEndElement();
        xml.WriteEndDocument();
        return count;
    }

    private static void WriteCell(XmlWriter xml, int column, int row, object? value, ReportColumnKind kind)
    {
        switch (value)
        {
            case null:
                return;
            case DateTime dt:
                WriteNumber(xml, column, row, dt.ToOADate().ToString("R", CultureInfo.InvariantCulture), StyleDateTime);
                return;
            case DateOnly day:
                WriteNumber(xml, column, row, day.ToDateTime(TimeOnly.MinValue).ToOADate().ToString("R", CultureInfo.InvariantCulture), StyleDate);
                return;
            case decimal or int or long or double when kind is ReportColumnKind.Money or ReportColumnKind.Integer:
                WriteNumber(xml, column, row, Convert.ToString(value, CultureInfo.InvariantCulture)!, kind == ReportColumnKind.Money ? StyleMoney : 0);
                return;
            default:
                WriteText(xml, column, row, Convert.ToString(value, CultureInfo.InvariantCulture) ?? string.Empty, 0);
                return;
        }
    }

    private static void WriteNumber(XmlWriter xml, int column, int row, string value, int style)
    {
        xml.WriteStartElement("c");
        xml.WriteAttributeString("r", $"{ColumnName(column)}{row}");
        if (style != 0) xml.WriteAttributeString("s", style.ToString(CultureInfo.InvariantCulture));
        xml.WriteElementString("v", value);
        xml.WriteEndElement();
    }

    private static void WriteText(XmlWriter xml, int column, int row, string text, int style)
    {
        xml.WriteStartElement("c");
        xml.WriteAttributeString("r", $"{ColumnName(column)}{row}");
        if (style != 0) xml.WriteAttributeString("s", style.ToString(CultureInfo.InvariantCulture));
        xml.WriteAttributeString("t", "inlineStr");
        xml.WriteStartElement("is");
        xml.WriteStartElement("t");
        xml.WriteAttributeString("xml", "space", null, "preserve");
        xml.WriteString(XmlSafe(text));
        xml.WriteEndElement();
        xml.WriteEndElement();
        xml.WriteEndElement();
    }

    /// <summary>Quita los caracteres que XML 1.0 no admite (controles, sustitutos sueltos): un dato así rompería el archivo.</summary>
    public static string XmlSafe(string text)
    {
        if (text.All(XmlConvert.IsXmlChar)) return text;
        var sb = new StringBuilder(text.Length);
        for (var i = 0; i < text.Length; i++)
        {
            if (XmlConvert.IsXmlChar(text[i])) sb.Append(text[i]);
            else if (i + 1 < text.Length && XmlConvert.IsXmlSurrogatePair(text[i + 1], text[i])) sb.Append(text[i]).Append(text[++i]);
        }
        return sb.ToString();
    }

    /// <summary>A, B, …, Z, AA, AB… para un índice de columna desde 0.</summary>
    public static string ColumnName(int index)
    {
        var name = string.Empty;
        for (var n = index + 1; n > 0; n = (n - 1) / 26) name = (char)('A' + (n - 1) % 26) + name;
        return name;
    }

    /// <summary>Nombre de hoja válido: sin <c>[ ] : * ? / \</c> y con 31 caracteres como máximo.</summary>
    private static string SheetName(string title)
    {
        var clean = new string(title.Where(c => c is not ('[' or ']' or ':' or '*' or '?' or '/' or '\\')).ToArray()).Trim();
        return clean.Length == 0 ? "Hoja1" : clean[..Math.Min(clean.Length, MaxSheetName)];
    }

    private static string SecurityElement(string text) => System.Security.SecurityElement.Escape(text);

    private static void WriteEntry(ZipArchive zip, string name, string content)
    {
        using var stream = zip.CreateEntry(name, CompressionLevel.Fastest).Open();
        var bytes = new UTF8Encoding(false).GetBytes(content.Trim());
        stream.Write(bytes);
    }
}
