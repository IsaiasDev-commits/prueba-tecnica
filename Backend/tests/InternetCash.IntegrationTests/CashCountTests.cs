using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InternetCash.Domain;

namespace InternetCash.IntegrationTests;

/// <summary>Fase 8: apertura con fondo inicial y cierre con arqueo, sobre SQL Server real.</summary>
[Collection(SqlServerCollection.Name)]
public class CashCountTests(SqlServerFixture sql)
{
    private const int Card = 2;

    /// <summary>Abre la caja con el fondo indicado, llama un turno nuevo y contrata: listo para cobrar.</summary>
    private static async Task<(HttpClient Cashier, int TurnId, int ContractId)> OpenAndHireAsync(CashScenario s, decimal openingAmount)
    {
        var cashier = await s.LoginAsync(s.CashierA);
        var opened = await CashScenario.PostAsync(cashier, $"/api/cashes/{s.CashId}/open", new { openingAmount });
        Assert.Equal(openingAmount, opened.GetProperty("openingAmount").GetDecimal());
        var turnId = await s.NewTurnAsync();
        await CashScenario.PostAsync(cashier, $"/api/turns/{turnId}/call", null);
        var contract = await CashScenario.PostAsync(cashier, "/api/contracts",
            new { turnId, clientId = s.ClientId, serviceId = s.ServiceId, methodPaymentId = MethodPaymentIds.Cash, termMonths = 12 });
        return (cashier, turnId, contract.GetProperty("contractId").GetInt32());
    }

    private static Task<JsonElement> PayAsync(HttpClient cashier, int turnId, int contractId, decimal amount, int method) =>
        CashScenario.PostAsync(cashier, "/api/payments", new { turnId, contractId, amount, methodPaymentId = method });

    private static async Task<HttpResponseMessage> FinishAndCloseAsync(HttpClient cashier, CashScenario s, int turnId, object body)
    {
        await CashScenario.PostAsync(cashier, $"/api/turns/{turnId}/finish", null);
        return await cashier.PostAsJsonAsync($"/api/cashes/{s.CashId}/close", body);
    }

    [Fact]
    public async Task Expected_cash_is_the_opening_amount_plus_cash_payments_only()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await OpenAndHireAsync(s, 50m);
        await PayAsync(cashier, turnId, contractId, 25.50m, MethodPaymentIds.Cash);
        await PayAsync(cashier, turnId, contractId, 10m, MethodPaymentIds.Cash);
        await PayAsync(cashier, turnId, contractId, 40m, Card);

        var summary = await cashier.GetFromJsonAsync<JsonElement>("/api/cashes/session/summary");

        Assert.Equal("open", summary.GetProperty("status").GetString());
        Assert.Equal(50m, summary.GetProperty("openingAmount").GetDecimal());
        Assert.Equal(85.50m, summary.GetProperty("expectedCash").GetDecimal()); // 50 + 25,50 + 10; la tarjeta no entra
        Assert.Equal(3, summary.GetProperty("paymentsCount").GetInt32());
        Assert.Equal(75.50m, summary.GetProperty("paymentsTotal").GetDecimal());
        var byMethod = summary.GetProperty("byMethod").EnumerateArray()
            .ToDictionary(m => m.GetProperty("methodPaymentId").GetInt32(), m => (m.GetProperty("count").GetInt32(), m.GetProperty("amount").GetDecimal()));
        Assert.Equal((2, 35.50m), byMethod[MethodPaymentIds.Cash]);
        Assert.Equal((1, 40m), byMethod[Card]);
        // Cada pago queda ligado a la sesión en la que se cobró.
        var sessionId = summary.GetProperty("cashSessionId").GetInt32();
        Assert.Equal(3, await CashScenario.ScalarAsync(factory,
            $"SELECT COUNT(*) AS Value FROM dbo.payments WHERE cashsession_cashsessionid = {sessionId}"));
    }

    [Fact]
    public async Task Closing_with_a_matching_count_is_balanced_and_audited()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await OpenAndHireAsync(s, 20m);
        await PayAsync(cashier, turnId, contractId, 25.50m, MethodPaymentIds.Cash);

        var response = await FinishAndCloseAsync(cashier, s, turnId, new { declaredCash = 45.50m });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var count = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("balanced", count.GetProperty("status").GetString());
        Assert.Equal(45.50m, count.GetProperty("expectedCash").GetDecimal());
        Assert.Equal(45.50m, count.GetProperty("declaredCash").GetDecimal());
        Assert.Equal(0m, count.GetProperty("difference").GetDecimal());
        Assert.True(count.TryGetProperty("endDate", out var end) && end.ValueKind == JsonValueKind.String);

        var sessionId = count.GetProperty("cashSessionId").GetInt32();
        var log = await s.Admin.GetFromJsonAsync<JsonElement>($"/api/audit?action={AuditActions.CloseCash}&entityId={sessionId}");
        var details = JsonDocument.Parse(log.GetProperty("items")[0].GetProperty("details").GetString()!).RootElement;
        Assert.Equal(45.50m, details.GetProperty("expectedCash").GetDecimal());
        Assert.Equal(0m, details.GetProperty("difference").GetDecimal());
        // La caja quedó libre.
        Assert.Equal(HttpStatusCode.NoContent, (await cashier.GetAsync("/api/cashes/session")).StatusCode);
    }

    [Fact]
    public async Task A_difference_requires_a_note_and_is_recorded_as_shortage()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await OpenAndHireAsync(s, 0m);
        await PayAsync(cashier, turnId, contractId, 30m, MethodPaymentIds.Cash);
        await CashScenario.PostAsync(cashier, $"/api/turns/{turnId}/finish", null);

        var noAmount = await cashier.PostAsJsonAsync($"/api/cashes/{s.CashId}/close", new { note = "sin monto" });
        var noNote = await cashier.PostAsJsonAsync($"/api/cashes/{s.CashId}/close", new { declaredCash = 29.50m, note = "   " });
        var negative = await cashier.PostAsJsonAsync($"/api/cashes/{s.CashId}/close", new { declaredCash = -1m, note = "x" });

        foreach (var (r, field) in new[] { (noAmount, "declaredCash"), (noNote, "note"), (negative, "declaredCash") })
        {
            Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
            var body = await r.Content.ReadFromJsonAsync<JsonElement>();
            Assert.True(body.GetProperty("errors").TryGetProperty(field, out _), $"Se esperaba un error en «{field}»: {body}");
        }
        // Los intentos rechazados no cerraron la caja.
        Assert.Equal(HttpStatusCode.OK, (await cashier.GetAsync("/api/cashes/session")).StatusCode);

        var closed = await cashier.PostAsJsonAsync($"/api/cashes/{s.CashId}/close",
            new { declaredCash = 29.50m, note = "  Faltan 0,50: se entregó cambio de más  " });
        var count = await closed.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(HttpStatusCode.OK, closed.StatusCode);
        Assert.Equal("difference", count.GetProperty("status").GetString());
        Assert.Equal(-0.50m, count.GetProperty("difference").GetDecimal());
        Assert.Equal("Faltan 0,50: se entregó cambio de más", count.GetProperty("closeNote").GetString());
    }

    [Fact]
    public async Task Voided_payments_do_not_count_and_closing_freezes_the_expected_amount()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await OpenAndHireAsync(s, 0m);
        var voided = await PayAsync(cashier, turnId, contractId, 30m, MethodPaymentIds.Cash);
        var kept = await PayAsync(cashier, turnId, contractId, 12m, MethodPaymentIds.Cash);
        await CashScenario.PostAsync(s.Admin, $"/api/payments/{voided.GetProperty("paymentId").GetInt32()}/void", new { reason = "Cobro duplicado" });

        var response = await FinishAndCloseAsync(cashier, s, turnId, new { declaredCash = 12m });
        var count = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("balanced", count.GetProperty("status").GetString());
        Assert.Equal(12m, count.GetProperty("expectedCash").GetDecimal());

        // Una anulación posterior al cierre no reescribe el arqueo: queda la diferencia a la vista del supervisor.
        await CashScenario.PostAsync(s.Admin, $"/api/payments/{kept.GetProperty("paymentId").GetInt32()}/void", new { reason = "Error de registro" });
        var later = await s.Manager.GetFromJsonAsync<JsonElement>($"/api/cash-sessions/{count.GetProperty("cashSessionId").GetInt32()}");
        Assert.Equal(12m, later.GetProperty("expectedCash").GetDecimal());
        Assert.Equal(0m, later.GetProperty("paymentsTotal").GetDecimal());
    }

    [Fact]
    public async Task Logging_out_closes_without_count_and_supervisors_can_filter_the_history()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await OpenAndHireAsync(s, 5m);
        await PayAsync(cashier, turnId, contractId, 7m, MethodPaymentIds.Cash);
        Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync("/api/auth/logout", null)).StatusCode);

        var other = await s.LoginAsync(s.CashierB);
        var secondSession = (await CashScenario.PostAsync(other, $"/api/cashes/{s.CashId}/open", null)).GetProperty("cashSessionId").GetInt32();
        Assert.Equal(HttpStatusCode.OK, (await other.PostAsJsonAsync($"/api/cashes/{s.CashId}/close", new { declaredCash = 0m })).StatusCode);

        var uncounted = await s.Manager.GetFromJsonAsync<JsonElement>($"/api/cash-sessions?cashId={s.CashId}&status=uncounted");
        var item = Assert.Single(uncounted.GetProperty("items").EnumerateArray());
        Assert.Equal(s.CashierA.Username, item.GetProperty("username").GetString());
        Assert.Equal(JsonValueKind.Null, item.GetProperty("declaredCash").ValueKind);
        Assert.Equal(12m, item.GetProperty("expectedCash").GetDecimal()); // calculado: fondo 5 + 7 cobrados

        var all = await s.Admin.GetFromJsonAsync<JsonElement>($"/api/cash-sessions?cashId={s.CashId}");
        Assert.Equal(2, all.GetProperty("totalCount").GetInt32());
        Assert.Equal(secondSession, all.GetProperty("items")[0].GetProperty("cashSessionId").GetInt32()); // la más reciente primero
        Assert.Equal("balanced", all.GetProperty("items")[0].GetProperty("status").GetString());

        Assert.Equal(HttpStatusCode.BadRequest, (await s.Manager.GetAsync("/api/cash-sessions?status=otro")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await other.GetAsync("/api/cash-sessions")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync("/api/cashes/session/summary")).StatusCode);
    }

    [Fact]
    public async Task Opening_amount_is_validated_and_kept_when_reopening_the_own_session()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var cashier = await s.LoginAsync(s.CashierA);

        var negative = await cashier.PostAsJsonAsync($"/api/cashes/{s.CashId}/open", new { openingAmount = -5m });
        Assert.Equal(HttpStatusCode.BadRequest, negative.StatusCode);

        await CashScenario.PostAsync(cashier, $"/api/cashes/{s.CashId}/open", new { openingAmount = 15m });
        var again = await CashScenario.PostAsync(cashier, $"/api/cashes/{s.CashId}/open", new { openingAmount = 99m });
        Assert.Equal(15m, again.GetProperty("openingAmount").GetDecimal());
    }

    /// <summary>
    /// El cierre bloquea la sesión antes de sumar: con cobros y cierre simultáneos, cada pago o entra en el arqueo o es
    /// rechazado, nunca queda registrado fuera de él.
    /// </summary>
    [Fact]
    public async Task Payments_racing_the_close_are_either_counted_or_rejected()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (cashier, turnId, contractId) = await OpenAndHireAsync(s, 0m);

        var payments = Enumerable.Range(0, 8).Select(_ => cashier.PostAsJsonAsync("/api/payments",
            new { turnId, contractId, amount = 1m, methodPaymentId = MethodPaymentIds.Cash })).ToList();
        // El turno sigue en atención: para poder cerrar, se devuelve a la cola desde la base, en paralelo a los cobros.
        var close = Task.Run(async () =>
        {
            await CashScenario.SqlAsync(factory, $"UPDATE dbo.turn SET attentionstatus_statusid = 'PEN', usercashierid = NULL WHERE turnid = {turnId}");
            return await cashier.PostAsJsonAsync($"/api/cashes/{s.CashId}/close", new { declaredCash = 0m, note = "Prueba de concurrencia" });
        });
        var responses = await Task.WhenAll(payments);
        var closed = await close;

        Assert.Equal(HttpStatusCode.OK, closed.StatusCode);
        var sessionId = (await closed.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("cashSessionId").GetInt32();
        var registered = await CashScenario.ScalarAsync(factory, $"SELECT COUNT(*) AS Value FROM dbo.payments WHERE contract_contractid = {contractId}");
        var inSession = await CashScenario.ScalarAsync(factory,
            $"SELECT COUNT(*) AS Value FROM dbo.payments WHERE contract_contractid = {contractId} AND cashsession_cashsessionid = {sessionId}");
        var expected = await CashScenario.ScalarAsync(factory,
            $"SELECT CAST(expectedcash AS INT) AS Value FROM dbo.cashsession WHERE cashsessionid = {sessionId}");

        Assert.Equal(responses.Count(r => r.StatusCode == HttpStatusCode.Created), registered);
        Assert.Equal(registered, inSession);
        Assert.Equal(registered, expected); // 1 por pago, fondo 0
        Assert.All(responses, r => Assert.Contains(r.StatusCode, new[] { HttpStatusCode.Created, HttpStatusCode.Conflict, HttpStatusCode.BadRequest }));
    }
}
