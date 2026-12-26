using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InternetCash.Domain;

namespace InternetCash.IntegrationTests;

/// <summary>Fase 8: resumen diario de ingresos por caja, cajero y forma de pago, sobre SQL Server real.</summary>
[Collection(SqlServerCollection.Name)]
public class DailyIncomeTests(SqlServerFixture sql)
{
    private const int Card = 2;

    private static Task<JsonElement> PayAsync(HttpClient cashier, int turnId, int contractId, decimal amount, int method) =>
        CashScenario.PostAsync(cashier, "/api/payments", new { turnId, contractId, amount, methodPaymentId = method });

    [Fact]
    public async Task Groups_todays_payments_by_cash_cashier_and_method_and_reports_voided_apart()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);

        // Cajero A: 25,50 en efectivo, 40 con tarjeta y 10 que luego se anula.
        var (a, turnA, contract) = await s.ReadyToPayAsync();
        await PayAsync(a, turnA, contract, 25.50m, MethodPaymentIds.Cash);
        await PayAsync(a, turnA, contract, 40m, Card);
        var voided = await PayAsync(a, turnA, contract, 10m, MethodPaymentIds.Cash);
        await CashScenario.PostAsync(s.Admin, $"/api/payments/{voided.GetProperty("paymentId").GetInt32()}/void", new { reason = "Duplicado" });
        await CashScenario.PostAsync(a, $"/api/turns/{turnA}/finish", null);
        await CashScenario.PostAsync(a, $"/api/cashes/{s.CashId}/close", new { declaredCash = 25.50m });

        // Cajero B en la misma caja: 15 en efectivo.
        var b = await s.LoginAsync(s.CashierB);
        await CashScenario.PostAsync(b, $"/api/cashes/{s.CashId}/open", null);
        var turnB = await s.NewTurnAsync();
        await CashScenario.PostAsync(b, $"/api/turns/{turnB}/call", null);
        var paidByB = await PayAsync(b, turnB, contract, 15m, MethodPaymentIds.Cash);

        // Un pago anterior a la fase 8 (sin sesión de caja) y uno de ayer, que no debe contar.
        var legacy = await PayAsync(b, turnB, contract, 5m, Card);
        await CashScenario.SqlAsync(factory, $"UPDATE dbo.payments SET cashsession_cashsessionid = NULL WHERE paymentid = {legacy.GetProperty("paymentId").GetInt32()}");
        var old = await PayAsync(b, turnB, contract, 99m, MethodPaymentIds.Cash);
        await CashScenario.SqlAsync(factory, $"UPDATE dbo.payments SET paymentdate = DATEADD(DAY, -1, paymentdate) WHERE paymentid = {old.GetProperty("paymentId").GetInt32()}");

        var report = await s.Manager.GetFromJsonAsync<JsonElement>("/api/reports/daily-income");

        Assert.Equal(4, report.GetProperty("paymentsCount").GetInt32());
        Assert.Equal(85.50m, report.GetProperty("total").GetDecimal()); // 25,50 + 40 + 15 + 5
        Assert.Equal(1, report.GetProperty("voidedCount").GetInt32());
        Assert.Equal(10m, report.GetProperty("voidedAmount").GetDecimal());

        var byCash = report.GetProperty("byCash").EnumerateArray().ToList();
        Assert.Equal(2, byCash.Count);
        Assert.Equal(s.CashId, byCash[0].GetProperty("cashId").GetInt32());
        Assert.Equal(80.50m, byCash[0].GetProperty("amount").GetDecimal());
        Assert.Equal(40.50m, byCash[0].GetProperty("cashAmount").GetDecimal());
        Assert.Equal(JsonValueKind.Null, byCash[1].GetProperty("cashId").ValueKind); // los pagos sin sesión van al final
        Assert.Equal("Sin caja asociada", byCash[1].GetProperty("cashDescription").GetString());

        var byCashier = report.GetProperty("byCashier").EnumerateArray()
            .ToDictionary(c => c.GetProperty("username").GetString()!, c => (c.GetProperty("count").GetInt32(), c.GetProperty("amount").GetDecimal()));
        Assert.Equal((2, 65.50m), byCashier[s.CashierA.Username]);
        Assert.Equal((2, 20m), byCashier[s.CashierB.Username]);

        var byMethod = report.GetProperty("byMethod").EnumerateArray()
            .ToDictionary(m => m.GetProperty("methodPaymentId").GetInt32(), m => m.GetProperty("amount").GetDecimal());
        Assert.Equal(40.50m, byMethod[MethodPaymentIds.Cash]);
        Assert.Equal(45m, byMethod[Card]);

        // Ayer solo está el pago movido.
        var date = DateOnly.Parse(report.GetProperty("date").GetString()!);
        var yesterday = await s.Admin.GetFromJsonAsync<JsonElement>($"/api/reports/daily-income?date={date.AddDays(-1):yyyy-MM-dd}");
        Assert.Equal(99m, yesterday.GetProperty("total").GetDecimal());
        Assert.NotEqual(0, paidByB.GetProperty("paymentId").GetInt32());
    }

    [Fact]
    public async Task A_day_without_payments_is_an_empty_summary_and_cashiers_cannot_see_it()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var cashier = await s.LoginAsync(s.CashierA);

        var report = await s.Admin.GetFromJsonAsync<JsonElement>("/api/reports/daily-income?date=2020-01-01");

        Assert.Equal(0, report.GetProperty("paymentsCount").GetInt32());
        Assert.Equal(0m, report.GetProperty("total").GetDecimal());
        Assert.Empty(report.GetProperty("byCash").EnumerateArray());
        Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync("/api/reports/daily-income")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await s.Admin.GetAsync("/api/reports/daily-income?date=no-es-fecha")).StatusCode);
    }
}
