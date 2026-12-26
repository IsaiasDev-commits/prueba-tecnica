using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using InternetCash.Domain;

namespace InternetCash.IntegrationTests;

/// <summary>Fase 8: exportación de pagos y turnos (CSV/XLSX) por HTTP, sobre SQL Server real.</summary>
[Collection(SqlServerCollection.Name)]
public class ReportExportTests(SqlServerFixture sql)
{
    [Fact]
    public async Task Payments_export_lists_current_and_voided_payments_in_csv_and_xlsx_and_is_audited()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await s.ReadyToPayAsync();
        var kept = (await CashScenario.PostAsync(cashier, "/api/payments", new { turnId, contractId, amount = 25.50m, reference = "=1+1" }))
            .GetProperty("paymentId").GetInt32();
        var voided = (await CashScenario.PostAsync(cashier, "/api/payments", new { turnId, contractId, amount = 10m }))
            .GetProperty("paymentId").GetInt32();
        await CashScenario.PostAsync(s.Admin, $"/api/payments/{voided}/void", new { reason = "Cobro duplicado" });

        var csv = await s.Manager.GetAsync("/api/reports/payments");
        Assert.Equal(HttpStatusCode.OK, csv.StatusCode);
        Assert.Equal("text/csv", csv.Content.Headers.ContentType?.MediaType);
        Assert.Matches(@"^pagos-\d{8}-\d{8}\.csv$", csv.Content.Headers.ContentDisposition?.FileNameStar ?? csv.Content.Headers.ContentDisposition?.FileName);
        var lines = Encoding.UTF8.GetString(await csv.Content.ReadAsByteArrayAsync()).TrimStart('﻿').Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
        Assert.StartsWith("N.º pago;Fecha;Cliente;", lines[0]);
        Assert.Equal(3, lines.Length);
        Assert.StartsWith($"{kept};", lines[1]);
        Assert.Contains(";Cliente Pruebas;1700000001;", lines[1]);
        Assert.Contains(";25.50;'=1+1;Caja pruebas;cajeroit1;Vigente;;", lines[1]);
        Assert.StartsWith($"{voided};", lines[2]);
        Assert.Contains(";10.00;;Caja pruebas;cajeroit1;Anulado;", lines[2]);
        Assert.EndsWith(";Cobro duplicado", lines[2]);

        var xlsx = await s.Admin.GetAsync("/api/reports/payments?format=xlsx");
        Assert.Equal(HttpStatusCode.OK, xlsx.StatusCode);
        using var bytes = new MemoryStream(await xlsx.Content.ReadAsByteArrayAsync());
        using var doc = SpreadsheetDocument.Open(bytes, false);
        var rows = doc.WorkbookPart!.WorksheetParts.Single().Worksheet.Descendants<Row>().ToList();
        Assert.Equal(3, rows.Count);
        Assert.Equal(25.50m, decimal.Parse(rows[1].Elements<Cell>().Single(c => c.CellReference == "H2").CellValue!.Text,
            System.Globalization.CultureInfo.InvariantCulture));

        var log = await s.Admin.GetFromJsonAsync<JsonElement>($"/api/audit?action={AuditActions.ReportExported}");
        var details = log.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("details").GetString()!).ToList();
        Assert.Equal(2, details.Count);
        Assert.Contains(details, d => d.Contains("\"format\":\"csv\"") && d.Contains("\"rows\":2"));
        Assert.Contains(details, d => d.Contains("\"format\":\"xlsx\"") && d.Contains("\"rows\":2"));
    }

    [Fact]
    public async Task Turns_export_lists_the_turns_of_the_range_with_their_cashier()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        await s.ReadyToPayAsync();
        await s.NewTurnAsync();

        var csv = await s.Manager.GetStringAsync("/api/reports/turns?format=csv");

        var lines = csv.TrimStart('﻿').Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
        Assert.StartsWith("N.º turno;Turno;Día;Creado;Caja;Tipo de atención;Estado;Gestor;Cajero;Llamado;Atendido;Espera (min)", lines[0]);
        Assert.Equal(3, lines.Length);
        Assert.Contains(";Caja pruebas;", lines[1]);
        Assert.Contains(";gestorit1;cajeroit1;", lines[1]); // llamado por el cajero
        Assert.Contains(";gestorit1;;;;", lines[2]); // pendiente: sin cajero, sin llamada ni espera
    }

    [Fact]
    public async Task Export_is_for_supervisors_and_validates_range_and_format()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var cashier = await s.LoginAsync(s.CashierA);

        Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync("/api/reports/payments")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await s.Admin.GetAsync("/api/reports/turns?from=2026-01-01&to=2026-06-30")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await s.Admin.GetAsync("/api/reports/turns?from=2026-02-01&to=2026-01-01")).StatusCode);
        var bad = await s.Admin.GetAsync("/api/reports/payments?format=pdf");
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Contains("csv, xlsx", await bad.Content.ReadAsStringAsync());
    }
}
