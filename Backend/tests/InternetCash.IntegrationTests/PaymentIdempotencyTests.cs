using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace InternetCash.IntegrationTests;

/// <summary>Fase 6: pagos idempotentes (C1) y anulación con motivo (C2), sobre SQL Server real.</summary>
[Collection(SqlServerCollection.Name)]
public class PaymentIdempotencyTests(SqlServerFixture sql)
{
    private static HttpRequestMessage Pay(int turnId, int contractId, decimal? amount, string? key)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/payments")
        {
            Content = JsonContent.Create(new { turnId, contractId, amount, methodPaymentId = (int?)null, reference = "REF-1" }),
        };
        if (key is not null) request.Headers.Add("Idempotency-Key", key);
        return request;
    }

    private static async Task<int> PaymentsAsync(ApiFactory f, int contractId) =>
        await CashScenario.ScalarAsync(f, $"SELECT COUNT(*) AS Value FROM dbo.payments WHERE contract_contractid = {contractId}");

    private static async Task<string?> CodeAsync(HttpResponseMessage r) =>
        (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task Retrying_with_the_same_key_returns_the_original_payment_without_charging_twice()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await s.ReadyToPayAsync();
        var key = Guid.NewGuid().ToString();

        var first = await cashier.SendAsync(Pay(turnId, contractId, 10m, key));
        var retry = await cashier.SendAsync(Pay(turnId, contractId, 10.00m, key)); // mismo monto con otra escala

        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
        Assert.Equal("true", retry.Headers.GetValues("Idempotent-Replayed").Single());
        Assert.False(first.Headers.Contains("Idempotent-Replayed"));
        var original = await first.Content.ReadFromJsonAsync<JsonElement>();
        var replayed = await retry.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(original.GetProperty("paymentId").GetInt32(), replayed.GetProperty("paymentId").GetInt32());
        Assert.Equal(1, await PaymentsAsync(factory, contractId));
        // Una sola atención de pago en el turno (la otra es la de la contratación).
        Assert.Equal(1, await CashScenario.ScalarAsync(factory,
            $"SELECT COUNT(*) AS Value FROM dbo.attention WHERE turn_turnid = {turnId} AND attentiontype_attentiontypeid = 'PS'"));
    }

    [Fact]
    public async Task The_same_key_with_a_different_request_is_rejected()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await s.ReadyToPayAsync();
        var key = Guid.NewGuid().ToString();

        Assert.Equal(HttpStatusCode.Created, (await cashier.SendAsync(Pay(turnId, contractId, 10m, key))).StatusCode);
        var other = await cashier.SendAsync(Pay(turnId, contractId, 11m, key));

        Assert.Equal(HttpStatusCode.Conflict, other.StatusCode);
        Assert.Equal("idempotency_key_reused", await CodeAsync(other));
        Assert.Equal(1, await PaymentsAsync(factory, contractId));
    }

    [Fact]
    public async Task Concurrent_submissions_with_one_key_register_a_single_payment()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await s.ReadyToPayAsync();
        var key = Guid.NewGuid().ToString();

        var responses = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => cashier.SendAsync(Pay(turnId, contractId, 10m, key))));

        var statuses = responses.Select(r => r.StatusCode).ToList();
        Assert.Single(statuses, HttpStatusCode.Created);
        Assert.All(statuses, st => Assert.Contains(st, new[] { HttpStatusCode.Created, HttpStatusCode.OK }));
        var ids = await Task.WhenAll(responses.Select(async r => (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("paymentId").GetInt32()));
        Assert.Single(ids.Distinct());
        Assert.Equal(1, await PaymentsAsync(factory, contractId));
    }

    [Fact]
    public async Task A_retry_after_the_turn_was_finished_still_returns_the_payment()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await s.ReadyToPayAsync();
        var key = Guid.NewGuid().ToString();

        Assert.Equal(HttpStatusCode.Created, (await cashier.SendAsync(Pay(turnId, contractId, 10m, key))).StatusCode);
        await CashScenario.PostAsync(cashier, $"/api/turns/{turnId}/finish", null);
        var retry = await cashier.SendAsync(Pay(turnId, contractId, 10m, key));
        var withoutKey = await cashier.SendAsync(Pay(turnId, contractId, 10m, null));

        Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
        Assert.NotEqual(HttpStatusCode.Created, withoutKey.StatusCode); // sin clave: es un cobro nuevo y el turno ya no está en atención
        Assert.Equal(1, await PaymentsAsync(factory, contractId));
    }

    [Fact]
    public async Task Without_a_key_each_request_is_a_new_payment()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await s.ReadyToPayAsync();

        Assert.Equal(HttpStatusCode.Created, (await cashier.SendAsync(Pay(turnId, contractId, 10m, null))).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await cashier.SendAsync(Pay(turnId, contractId, 10m, null))).StatusCode);
        Assert.Equal(2, await PaymentsAsync(factory, contractId));
    }

    [Theory]
    // La clave vacía no se puede enviar por el TestServer (descarta la cabecera); la cubre CashFlowTests en el servicio.
    [InlineData("con espacios")]
    [InlineData("clave/con/barras")]
    [InlineData("x123456789x123456789x123456789x123456789x123456789x123456789x1234")] // 65
    public async Task Malformed_keys_are_rejected(string key)
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await s.ReadyToPayAsync();

        var response = await cashier.SendAsync(Pay(turnId, contractId, 10m, key));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("validation_failed", await CodeAsync(response));
        Assert.Equal(0, await PaymentsAsync(factory, contractId));
    }

    [Fact]
    public async Task Voiding_records_who_when_and_why_and_removes_the_payment_from_totals()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await s.ReadyToPayAsync();
        var key = Guid.NewGuid().ToString();
        var created = await (await cashier.SendAsync(Pay(turnId, contractId, 10m, key))).Content.ReadFromJsonAsync<JsonElement>();
        var id = created.GetProperty("paymentId").GetInt32();

        // Sin motivo, o por un cajero: no se anula.
        var noReason = await s.Admin.PostAsJsonAsync($"/api/payments/{id}/void", new { reason = "  " });
        Assert.Equal(HttpStatusCode.BadRequest, noReason.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await cashier.PostAsJsonAsync($"/api/payments/{id}/void", new { reason = "Cobro duplicado" })).StatusCode);
        // El DELETE sin motivo ya no existe.
        Assert.Equal(HttpStatusCode.MethodNotAllowed, (await s.Admin.DeleteAsync($"/api/payments/{id}")).StatusCode);

        var voided = await s.Admin.PostAsJsonAsync($"/api/payments/{id}/void", new { reason = "  Cobro duplicado  " });
        Assert.Equal(HttpStatusCode.OK, voided.StatusCode);
        var body = await voided.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Cobro duplicado", body.GetProperty("voidReason").GetString());
        Assert.Equal(1, body.GetProperty("voidedBy").GetInt32()); // administrador sembrado
        Assert.Equal(JsonValueKind.String, body.GetProperty("voidedAt").ValueKind);

        // Anular dos veces es un conflicto.
        var again = await s.Admin.PostAsJsonAsync($"/api/payments/{id}/void", new { reason = "Otra vez" });
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);

        // Fuera de listados e indicadores; visible para el administrador con includeVoided.
        var list = await s.Admin.GetFromJsonAsync<JsonElement>($"/api/payments?contractId={contractId}");
        Assert.Equal(0, list.GetProperty("totalCount").GetInt32());
        var withVoided = await s.Admin.GetFromJsonAsync<JsonElement>($"/api/payments?contractId={contractId}&includeVoided=true");
        Assert.Equal(id, withVoided.GetProperty("items")[0].GetProperty("paymentId").GetInt32());
        Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync($"/api/payments?includeVoided=true")).StatusCode);
        var ops = await s.Admin.GetFromJsonAsync<JsonElement>("/api/dashboard/operations");
        Assert.All(ops.GetProperty("cashiers").EnumerateArray(), c => Assert.Equal(0m, c.GetProperty("paymentsAmount").GetDecimal()));

        // Reintentar el cobro anulado con su clave no vuelve a cobrar: devuelve el pago, ya anulado.
        var retry = await cashier.SendAsync(Pay(turnId, contractId, 10m, key));
        Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
        Assert.Equal("Cobro duplicado", (await retry.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("voidReason").GetString());
        Assert.Equal(1, await PaymentsAsync(factory, contractId));
    }
}
