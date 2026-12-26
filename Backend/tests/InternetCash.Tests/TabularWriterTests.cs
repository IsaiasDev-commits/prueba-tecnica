using System.Text;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using DocumentFormat.OpenXml.Validation;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Reporting;
using InternetCash.Application.Services;
using InternetCash.Domain;
using InternetCash.Domain.Exceptions;
using InternetCash.Infrastructure.Services.Documents;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Tests;

/// <summary>Reportes exportables (fase 8): escritores CSV y XLSX, y reglas del servicio de exportación.</summary>
public class TabularWriterTests
{
    private static readonly ReportColumn[] Columns =
    [
        new("N.º", ReportColumnKind.Integer), new("Fecha", ReportColumnKind.DateTime), new("Día", ReportColumnKind.Date),
        new("Cliente"), new("Monto", ReportColumnKind.Money), new("Nota"),
    ];

    private static readonly object?[][] Rows =
    [
        [1, new DateTime(2026, 12, 15, 9, 30, 5), new DateOnly(2026, 12, 15), "Ana Núñez; \"la Pérez\"", 1234.5m, "=HYPERLINK(\"x\")"],
        [2, null, null, "Bob\x01 Ruiz", 0.1m, null],
    ];

    private static async IAsyncEnumerable<object?[]> Async(IEnumerable<object?[]> rows)
    {
        foreach (var r in rows) { await Task.Yield(); yield return r; }
    }

    [Fact]
    public async Task Csv_is_utf8_with_bom_semicolon_separated_quoted_and_free_of_formulas()
    {
        using var output = new MemoryStream();
        var count = await new CsvTabularWriter().WriteAsync(output, "Pagos", Columns, Async(Rows));

        Assert.Equal(2, count);
        var bytes = output.ToArray();
        Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF }, bytes[..3]);
        var lines = Encoding.UTF8.GetString(bytes, 3, bytes.Length - 3).Split("\r\n");
        Assert.Equal("N.º;Fecha;Día;Cliente;Monto;Nota", lines[0]);
        Assert.Equal("1;2026-12-15 09:30:05;2026-12-15;\"Ana Núñez; \"\"la Pérez\"\"\";1234.50;\"'=HYPERLINK(\"\"x\"\")\"", lines[1]);
        Assert.Equal("2;;;Bob\x01 Ruiz;0.10;", lines[2]);
        Assert.Equal("", lines[3]);
    }

    [Theory]
    [InlineData("=1+1", "'=1+1")]
    [InlineData("+57 99", "'+57 99")]
    [InlineData("-2", "'-2")]
    [InlineData("@SUM(A1)", "'@SUM(A1)")]
    [InlineData("línea\nnueva", "\"línea\nnueva\"")]
    [InlineData("normal", "normal")]
    public void Csv_quote_neutralizes_formulas_and_escapes(string input, string expected) =>
        Assert.Equal(expected, CsvTabularWriter.Quote(input));

    [Fact]
    public async Task Xlsx_is_a_valid_workbook_with_typed_cells()
    {
        using var output = new MemoryStream();
        var count = await new XlsxTabularWriter().WriteAsync(output, "Pagos 2026-12-01 a 2026-12-15", Columns, Async(Rows));
        Assert.Equal(2, count);

        output.Position = 0;
        using var doc = SpreadsheetDocument.Open(output, false);
        Assert.Empty(new OpenXmlValidator().Validate(doc).Select(e => $"{e.Path?.XPath}: {e.Description}"));
        var sheet = Assert.Single(doc.WorkbookPart!.Workbook.Sheets!.Elements<Sheet>());
        Assert.Equal("Pagos 2026-12-01 a 2026-12-15", sheet.Name!.Value);
        var rows = doc.WorkbookPart.WorksheetParts.Single().Worksheet.Descendants<Row>().ToList();
        Assert.Equal(3, rows.Count);

        string Text(Cell c) => c.InlineString?.Text?.Text ?? c.CellValue!.Text;
        Assert.Equal(["N.º", "Fecha", "Día", "Cliente", "Monto", "Nota"], rows[0].Elements<Cell>().Select(Text));
        var first = rows[1].Elements<Cell>().ToList();
        Assert.Equal("1", first[0].CellValue!.Text);
        Assert.Equal(new DateTime(2026, 12, 15, 9, 30, 5), DateTime.FromOADate(double.Parse(first[1].CellValue!.Text, System.Globalization.CultureInfo.InvariantCulture)));
        Assert.Equal("Ana Núñez; \"la Pérez\"", Text(first[3]));
        Assert.Equal("1234.5", first[4].CellValue!.Text);
        Assert.Null(first[5].CellFormula); // el texto que parece fórmula queda como texto
        Assert.Equal("=HYPERLINK(\"x\")", Text(first[5]));
        var second = rows[2].Elements<Cell>().ToList();
        Assert.Equal("Bob Ruiz", Text(second.Single(c => c.CellReference == "D3"))); // carácter de control eliminado
        Assert.DoesNotContain(second, c => c.CellReference == "B3"); // celdas nulas omitidas
    }

    [Theory]
    [InlineData(0, "A")]
    [InlineData(25, "Z")]
    [InlineData(26, "AA")]
    [InlineData(701, "ZZ")]
    [InlineData(702, "AAA")]
    public void Xlsx_column_names(int index, string expected) => Assert.Equal(expected, XlsxTabularWriter.ColumnName(index));

    private static ReportExportAppService Service(TestContext t) =>
        new(t.Db, t.Clock, [new CsvTabularWriter(), new XlsxTabularWriter()]);

    [Theory]
    [InlineData("2026-12-10", "2026-12-01", null, "from")]
    [InlineData("2026-01-01", "2026-04-04", null, "to")] // 94 días
    [InlineData(null, null, "pdf", "format")]
    public async Task Export_rejects_invalid_ranges_and_formats(string? from, string? to, string? format, string field)
    {
        using var t = new TestContext();
        var query = new ReportExportQuery(from is null ? null : DateOnly.Parse(from), to is null ? null : DateOnly.Parse(to), format);

        var ex = await Assert.ThrowsAsync<ValidationException>(() => Service(t).PaymentsAsync(query));

        Assert.Contains(field, ex.Errors.Keys);
    }

    [Fact]
    public async Task Export_accepts_exactly_93_days_defaults_to_today_and_is_audited()
    {
        using var t = new TestContext();
        await using (var file = await Service(t).TurnsAsync(new ReportExportQuery(new DateOnly(2026, 1, 1), new DateOnly(2026, 4, 3), "XLSX"))) // 93 días
            Assert.Equal("turnos-20260101-20260403.xlsx", file.FileName);

        await using var today = await Service(t).PaymentsAsync(new ReportExportQuery());
        Assert.Equal($"pagos-{t.Clock.Today:yyyyMMdd}-{t.Clock.Today:yyyyMMdd}.csv", today.FileName);
        Assert.Equal("text/csv", today.ContentType);
        Assert.Equal(0, today.Content.Position);

        var audits = await t.Db.AuditLogs.Where(a => a.Action == AuditActions.ReportExported).OrderBy(a => a.AuditLogId).ToListAsync();
        Assert.Equal(["turnos", "pagos"], audits.Select(a => a.EntityId));
        Assert.Contains("\"rows\":0", audits[1].Details);
    }
}
