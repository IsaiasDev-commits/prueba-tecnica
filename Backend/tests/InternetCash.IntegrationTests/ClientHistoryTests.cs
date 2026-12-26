using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace InternetCash.IntegrationTests;

/// <summary>Fase 8: historial del cliente (UNION ALL paginado en SQL) por HTTP, sobre SQL Server real.</summary>
[Collection(SqlServerCollection.Name)]
public class ClientHistoryTests(SqlServerFixture sql)
{
    [Fact]
    public async Task History_lists_contract_payments_and_voids_newest_first_and_paginates()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await s.ReadyToPayAsync();
        var first = (await CashScenario.PostAsync(cashier, "/api/payments", new { turnId, contractId, amount = 25.50m, reference = "Diciembre" }))
            .GetProperty("paymentId").GetInt32();
        await CashScenario.PostAsync(s.Admin, $"/api/payments/{first}/void", new { reason = "Cobro duplicado" });

        var history = await cashier.GetFromJsonAsync<JsonElement>($"/api/clients/{s.ClientId}/history?page=1&pageSize=10");

        Assert.Equal(4, history.GetProperty("totalCount").GetInt32());
        var items = history.GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(["payment.voided", "payment", "contract.created", "client.created"], items.Select(e => e.GetProperty("kind").GetString()));
        Assert.Equal(first, items[0].GetProperty("paymentId").GetInt32());
        Assert.Equal("Cobro duplicado", items[0].GetProperty("detail").GetString());
        Assert.Equal(ApiFactory.AdminUsername, items[0].GetProperty("username").GetString());
        Assert.Equal(25.50m, items[1].GetProperty("amount").GetDecimal());
        Assert.Equal("Diciembre", items[1].GetProperty("detail").GetString());
        Assert.Equal(s.CashierA.Username, items[1].GetProperty("username").GetString());
        Assert.Equal(contractId, items[2].GetProperty("contractId").GetInt32());
        Assert.Equal("Plan pruebas", items[2].GetProperty("title").GetString());

        var page2 = await s.Admin.GetFromJsonAsync<JsonElement>($"/api/clients/{s.ClientId}/history?page=2&pageSize=3");
        Assert.Equal("client.created", Assert.Single(page2.GetProperty("items").EnumerateArray()).GetProperty("kind").GetString());
    }

    [Fact]
    public async Task History_requires_cashier_or_admin_and_an_existing_client()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);

        Assert.Equal(HttpStatusCode.Forbidden, (await s.Manager.GetAsync($"/api/clients/{s.ClientId}/history")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await s.Admin.GetAsync("/api/clients/999999/history")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await s.Admin.GetAsync($"/api/clients/{s.ClientId}/history?pageSize=0")).StatusCode);
    }
}
