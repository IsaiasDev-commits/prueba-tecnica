using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InternetCash.Domain;

namespace InternetCash.IntegrationTests;

/// <summary>Fase 8: comprobante de pago en PDF por HTTP, sobre SQL Server real.</summary>
[Collection(SqlServerCollection.Name)]
public class PaymentReceiptTests(SqlServerFixture sql)
{
    [Fact]
    public async Task Cashier_and_admin_download_the_receipt_and_each_issue_is_audited()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await s.ReadyToPayAsync();
        var paid = await CashScenario.PostAsync(cashier, "/api/payments", new { turnId, contractId, amount = 25.50m, reference = "Diciembre" });
        var id = paid.GetProperty("paymentId").GetInt32();

        foreach (var client in new[] { cashier, s.Admin })
        {
            var response = await client.GetAsync($"/api/payments/{id}/receipt");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("application/pdf", response.Content.Headers.ContentType?.MediaType);
            Assert.Equal($"comprobante-{id:D6}.pdf", response.Content.Headers.ContentDisposition?.FileNameStar ?? response.Content.Headers.ContentDisposition?.FileName);
            var bytes = await response.Content.ReadAsByteArrayAsync();
            Assert.Equal("%PDF-1.4", System.Text.Encoding.ASCII.GetString(bytes, 0, 8));
        }

        var log = await s.Admin.GetFromJsonAsync<JsonElement>($"/api/audit?action={AuditActions.ReceiptIssued}&entityId={id}");
        Assert.Equal(2, log.GetProperty("totalCount").GetInt32());
        Assert.Equal(HttpStatusCode.Forbidden, (await s.Manager.GetAsync($"/api/payments/{id}/receipt")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await s.Admin.GetAsync("/api/payments/999999/receipt")).StatusCode);
    }

    [Fact]
    public async Task A_voided_payment_still_has_a_receipt_marked_as_voided()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await s.ReadyToPayAsync();
        var id = (await CashScenario.PostAsync(cashier, "/api/payments", new { turnId, contractId, amount = 10m })).GetProperty("paymentId").GetInt32();
        await CashScenario.PostAsync(s.Admin, $"/api/payments/{id}/void", new { reason = "Cobro duplicado" });

        var response = await s.Admin.GetAsync($"/api/payments/{id}/receipt");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var log = await s.Admin.GetFromJsonAsync<JsonElement>($"/api/audit?action={AuditActions.ReceiptIssued}&entityId={id}");
        Assert.Contains("\"voided\":true", log.GetProperty("items")[0].GetProperty("details").GetString());
    }
}
