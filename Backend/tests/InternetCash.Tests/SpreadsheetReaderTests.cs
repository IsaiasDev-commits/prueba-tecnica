using System.IO.Compression;
using System.Text;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using InternetCash.Domain.Exceptions;
using InternetCash.Infrastructure.Services.Files;

namespace InternetCash.Tests;

public class SpreadsheetReaderTests
{
    private readonly SpreadsheetReader _reader = new();

    private static MemoryStream Text(string content, bool bom = false) =>
        new((bom ? Encoding.UTF8.GetPreamble() : []).Concat(Encoding.UTF8.GetBytes(content)).ToArray());

    [Fact]
    public void Csv_rows_keep_their_line_number_normalized_headers_and_quoted_separators()
    {
        var csv = "Nombres;Identificación;Dirección\n\nAna;0912345678;\"Av. 1; casa 2\"\n;;\nLuis;0923456789;\"Calle \"\"B\"\"\"\n";

        var rows = _reader.ReadRows(Text(csv, bom: true), "c.csv").ToList();

        Assert.Equal([3, 5], rows.Select(r => r.RowNumber));
        Assert.Equal("Av. 1; casa 2", rows[0].Values["direccion"]);
        Assert.Equal("0912345678", rows[0].Values["identificacion"]);
        Assert.Equal("Calle \"B\"", rows[1].Values["direccion"]);
        Assert.Equal(["nombres", "identificacion", "direccion"], _reader.ReadHeaders(Text(csv, bom: true), "c.csv"));
    }

    /// <summary>
    /// Las cabeceras que se validan al subir (obligatorias y prohibidas) deben normalizarse igual que al leer las filas:
    /// si no, «Contraseña» o «PASSWORD» no se reconocían como columna prohibida (D-3) y «Nombres» no contaba como
    /// «nombres».
    /// </summary>
    [Fact]
    public void Headers_are_normalized_like_row_keys_in_csv_and_xlsx()
    {
        Assert.Equal(["usuario", "contrasena", "password", "nombrecompleto"],
            _reader.ReadHeaders(Text("Usuario,Contraseña,PASSWORD, Nombre_Completo \nana1,x,y,z\n"), "u.csv"));
        using var xlsx = Workbook((1, ["Nombres", "Identificación", "@Clave"]), (2, ["Ana", "#1", "@x"]));
        Assert.Equal(["nombres", "identificacion", "clave"], _reader.ReadHeaders(xlsx, "c.xlsx"));
    }

    [Fact]
    public void Csv_is_not_truncated()
    {
        var csv = new StringBuilder("nombres\n");
        for (var i = 0; i < 12_000; i++) csv.Append("n").Append(i).Append('\n');

        Assert.Equal(12_000, _reader.ReadRows(Text(csv.ToString()), "c.csv").Count());
    }

    [Fact]
    public void Xlsx_reads_shared_inline_numeric_and_sparse_cells_with_real_row_numbers()
    {
        using var xlsx = Workbook(
            (1, ["Nombres", "Apellidos", "Identificación"]),
            (2, ["Ana", "Pérez", "#912345678"]),
            (4, ["Luis", null, "@1234567890"]));

        var rows = _reader.ReadRows(xlsx, "c.xlsx").ToList();

        Assert.Equal([2, 4], rows.Select(r => r.RowNumber));
        Assert.Equal("Ana", rows[0].Values["nombres"]);
        Assert.Equal("Pérez", rows[0].Values["apellidos"]);
        Assert.Equal("912345678", rows[0].Values["identificacion"]); // celda numérica: Excel ya guardó 0912345678 sin el cero
        Assert.Equal("", rows[1].Values["apellidos"]);               // celda ausente
        Assert.Equal("1234567890", rows[1].Values["identificacion"]); // cadena en línea
    }

    [Fact]
    public void Xlsx_with_many_rows_is_read_completely()
    {
        var data = new List<(int, string?[])> { (1, ["nombres"]) };
        for (var i = 2; i <= 20_001; i++) data.Add((i, [$"n{i}"]));
        using var xlsx = Workbook(data.ToArray());

        Assert.Equal(20_000, _reader.ReadRows(xlsx, "c.xlsx").Count());
    }

    [Theory]
    [InlineData("datos.txt")]
    [InlineData("datos.xls")]
    public void Unsupported_extensions_are_rejected(string name) =>
        Assert.Throws<BusinessRuleException>(() => _reader.Validate(Text("a,b\n"), name));

    [Fact]
    public void A_non_zip_file_named_xlsx_is_rejected() =>
        Assert.Throws<BusinessRuleException>(() => _reader.Validate(Text("nombres\nAna\n"), "c.xlsx"));

    [Fact]
    public void Binary_content_named_csv_is_rejected()
    {
        Assert.Throws<BusinessRuleException>(() => _reader.Validate(new MemoryStream([0x4D, 0x5A, 0x00, 0x01]), "c.csv"));
        using var xlsx = Workbook((1, ["nombres"]));
        Assert.Throws<BusinessRuleException>(() => _reader.Validate(xlsx, "c.csv"));
    }

    [Fact]
    public void Zip_bombs_are_rejected_before_reading()
    {
        var zip = new MemoryStream();
        using (var archive = new ZipArchive(zip, ZipArchiveMode.Create, leaveOpen: true))
        using (var entry = archive.CreateEntry("xl/worksheets/sheet1.xml", CompressionLevel.SmallestSize).Open())
            entry.Write(new byte[10 * 1024 * 1024]); // 10 MB de ceros: ratio de compresión ~1000:1
        zip.Position = 0;

        var error = Assert.Throws<BusinessRuleException>(() => _reader.Validate(zip, "c.xlsx"));
        Assert.Contains("descomprimido", error.Message);
        Assert.Equal(0, zip.Position);
    }

    [Fact]
    public void A_damaged_workbook_fails_as_a_business_error_while_reading()
    {
        var zip = new MemoryStream();
        using (var archive = new ZipArchive(zip, ZipArchiveMode.Create, leaveOpen: true))
        using (var writer = new StreamWriter(archive.CreateEntry("[Content_Types].xml").Open()))
            writer.Write("esto no es un libro");
        zip.Position = 0;

        Assert.Throws<BusinessRuleException>(() => _reader.ReadRows(zip, "c.xlsx").ToList());
    }

    /// <summary>
    /// Libro con OpenXML SDK. Prefijos de valor: sin prefijo = cadena compartida (como Excel), "#" = número,
    /// "@" = cadena en línea; null = celda ausente.
    /// </summary>
    private static MemoryStream Workbook(params (int Row, string?[] Values)[] rows)
    {
        var stream = new MemoryStream();
        using (var document = SpreadsheetDocument.Create(stream, SpreadsheetDocumentType.Workbook))
        {
            var workbook = document.AddWorkbookPart();
            workbook.Workbook = new Workbook();
            var shared = workbook.AddNewPart<SharedStringTablePart>();
            shared.SharedStringTable = new SharedStringTable();
            var worksheet = workbook.AddNewPart<WorksheetPart>();
            var sheetData = new SheetData();
            foreach (var (rowIndex, values) in rows)
            {
                var row = new Row { RowIndex = (uint)rowIndex };
                for (var c = 0; c < values.Length; c++)
                {
                    var value = values[c];
                    if (value is null) continue;
                    var reference = $"{(char)('A' + c)}{rowIndex}";
                    row.Append(value[0] switch
                    {
                        '#' => new Cell { CellReference = reference, CellValue = new CellValue(value[1..]), DataType = CellValues.Number },
                        '@' => new Cell { CellReference = reference, DataType = CellValues.InlineString, InlineString = new InlineString(new Text(value[1..])) },
                        _ => SharedCell(shared.SharedStringTable, reference, value),
                    });
                }
                sheetData.Append(row);
            }
            worksheet.Worksheet = new Worksheet(sheetData);
            workbook.Workbook.AppendChild(new Sheets(new Sheet { Id = workbook.GetIdOfPart(worksheet), SheetId = 1, Name = "Datos" }));
        }
        stream.Position = 0;
        return stream;
    }

    private static Cell SharedCell(SharedStringTable table, string reference, string value)
    {
        table.AppendChild(new SharedStringItem(new Text(value)));
        return new Cell { CellReference = reference, CellValue = new CellValue(table.ChildElements.Count - 1), DataType = CellValues.SharedString };
    }
}
