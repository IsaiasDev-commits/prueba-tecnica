using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InternetCash.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.IntegrationTests;

/// <summary>Fase 6: listados paginados (D-5), búsqueda de clientes y evolución diaria del dashboard, sobre SQL Server real.</summary>
[Collection(SqlServerCollection.Name)]
public class ListingTests(SqlServerFixture sql)
{
    private static async Task SqlAsync(ApiFactory factory, string command)
    {
        using var scope = factory.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.ExecuteSqlRawAsync(command);
    }

    private static Task InsertClientsAsync(ApiFactory factory) => SqlAsync(factory, """
        INSERT client (name, lastname, identification, email, phonenumber, address, referenceaddress, active, creationdate, usercreate, isdeleted)
        VALUES (N'Ana', N'García', '1712345678', N'ana@it.local', '0991111111', N'Av. Principal 123 y Secundaria', N'Frente al parque central', 1, SYSUTCDATETIME(), 1, 0),
               (N'Luis', N'García', '1798765432', N'luis@it.local', '0992222222', N'Av. Principal 123 y Secundaria', N'Frente al parque central', 1, SYSUTCDATETIME(), 1, 0),
               (N'Bea', N'Andrade', '0912345678', N'bea@correo.ec', '0993333333', N'Av. Principal 123 y Secundaria', N'Frente al parque central', 1, SYSUTCDATETIME(), 1, 0),
               (N'Carla', N'Zambrano', '0998877665', N'carla@it.local', '0994444444', N'Av. Principal 123 y Secundaria', N'Frente al parque central', 1, SYSUTCDATETIME(), 1, 0),
               (N'Borrado', N'Andrade', '0911111111', N'borrado@it.local', '0995555555', N'Av. Principal 123 y Secundaria', N'Frente al parque central', 1, SYSUTCDATETIME(), 1, 1);
        """);

    private static List<string> Names(JsonElement page) =>
        page.GetProperty("items").EnumerateArray().Select(i => $"{i.GetProperty("lastName").GetString()} {i.GetProperty("name").GetString()}").ToList();

    [Fact]
    public async Task Client_list_is_paged_in_a_stable_order_without_deleted_rows()
    {
        await using var factory = new ApiFactory(sql);
        using var admin = await factory.AdminClientAsync();
        await InsertClientsAsync(factory);

        var first = await admin.GetFromJsonAsync<JsonElement>("/api/clients?page=1&pageSize=2");
        var second = await admin.GetFromJsonAsync<JsonElement>("/api/clients?page=2&pageSize=2");
        var beyond = await admin.GetFromJsonAsync<JsonElement>("/api/clients?page=9&pageSize=2");

        Assert.Equal(4, first.GetProperty("totalCount").GetInt32()); // sin el eliminado
        Assert.Equal(1, first.GetProperty("page").GetInt32());
        Assert.Equal(2, first.GetProperty("pageSize").GetInt32());
        Assert.Equal(["Andrade Bea", "García Ana"], Names(first));
        Assert.Equal(["García Luis", "Zambrano Carla"], Names(second));
        Assert.Empty(beyond.GetProperty("items").EnumerateArray());

        // Sin parámetros: página 1 de 20.
        var defaults = await admin.GetFromJsonAsync<JsonElement>("/api/clients");
        Assert.Equal(20, defaults.GetProperty("pageSize").GetInt32());
        Assert.Equal(4, defaults.GetProperty("items").GetArrayLength());
    }

    [Theory]
    [InlineData("/api/clients?pageSize=101")]
    [InlineData("/api/clients?page=0")]
    [InlineData("/api/users?pageSize=0")]
    [InlineData("/api/payments?pageSize=500")]
    [InlineData("/api/contracts?page=-1")]
    [InlineData("/api/attentions?pageSize=1000")]
    [InlineData("/api/turns?pageSize=101")]
    public async Task Page_size_is_limited_to_100(string url)
    {
        await using var factory = new ApiFactory(sql);
        using var admin = await factory.AdminClientAsync();

        var response = await admin.GetAsync(url);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("validation_failed", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    [Theory]
    [InlineData("garcía", new[] { "García Ana", "García Luis" })]  // sin distinguir mayúsculas
    [InlineData("GARCÍA", new[] { "García Ana", "García Luis" })]
    [InlineData("garcia", new string[0])]                            // distingue tildes, igual que la intercalación CI_AS de v1
    [InlineData("arl", new[] { "Zambrano Carla" })]                  // contiene, en el nombre
    [InlineData("correo.ec", new[] { "Andrade Bea" })]               // contiene, en el correo
    [InlineData("17", new[] { "García Ana", "García Luis" })]        // solo dígitos: prefijo de identificación
    [InlineData("2345678", new string[0])]                           // ya no busca dígitos en medio de la identificación
    [InlineData("Borrado", new string[0])]                           // los eliminados no aparecen
    public async Task Client_search_keeps_the_v1_text_rules_and_uses_identification_prefixes(string search, string[] expected)
    {
        await using var factory = new ApiFactory(sql);
        using var admin = await factory.AdminClientAsync();
        await InsertClientsAsync(factory);

        var page = await admin.GetFromJsonAsync<JsonElement>($"/api/clients?search={Uri.EscapeDataString(search)}");

        Assert.Equal(expected, Names(page));
        Assert.Equal(expected.Length, page.GetProperty("totalCount").GetInt32());
    }

    [Fact]
    public async Task Dashboard_daily_activity_groups_payments_by_local_business_day()
    {
        await using var factory = new ApiFactory(sql);
        using var admin = await factory.AdminClientAsync();
        await InsertClientsAsync(factory);
        // Ecuador es UTC-5: 2026-12-02 04:59 UTC es el 1 de diciembre a las 23:59 local; 05:00 UTC ya es el 2.
        await SqlAsync(factory, """
            DECLARE @client int = (SELECT TOP 1 clientid FROM client WHERE identification = '1712345678');
            INSERT contract (startdate, enddate, service_serviceid, statuscontract_statusid, client_clientid, methodpayment_methodpaymentid, usercreate, creationdate, isdeleted)
            VALUES ('2026-11-01', '2027-11-01', (SELECT MIN(serviceid) FROM service), 'VIG', @client, (SELECT MIN(methodpaymentid) FROM methodpayment), 1, '2026-11-01', 0);
            DECLARE @contract int = SCOPE_IDENTITY();
            INSERT payments (paymentdate, client_clientid, contract_contractid, amount, methodpayment_methodpaymentid, usercashierid, reference, isdeleted)
            VALUES ('2026-12-02T04:59:00', @client, @contract, 10.00, (SELECT MIN(methodpaymentid) FROM methodpayment), 1, NULL, 0),
                   ('2026-12-02T05:00:00', @client, @contract, 20.00, (SELECT MIN(methodpaymentid) FROM methodpayment), 1, NULL, 0),
                   ('2026-12-02T12:00:00', @client, @contract, 99.00, (SELECT MIN(methodpaymentid) FROM methodpayment), 1, NULL, 1); -- anulado
            INSERT turn (description, date, turndate, cash_cashid, usergestorid, attentiontype_attentiontypeid, attentionstatus_statusid, isdeleted)
            VALUES ('AC0001', '2026-12-01T15:00:00', '2026-12-01', (SELECT MIN(cashid) FROM cash), 1, 'AC', 'PEN', 0),
                   ('AC0001', '2026-12-02T15:00:00', '2026-12-02', (SELECT MIN(cashid) FROM cash), 1, 'AC', 'PEN', 0),
                   ('AC0002', '2026-12-02T16:00:00', '2026-12-02', (SELECT MIN(cashid) FROM cash), 1, 'AC', 'PEN', 0);
            """);

        var ops = await admin.GetFromJsonAsync<JsonElement>("/api/dashboard/operations?from=2026-11-30&to=2026-12-02");
        var daily = ops.GetProperty("daily").EnumerateArray()
            .Select(d => (d.GetProperty("date").GetString(), d.GetProperty("turns").GetInt32(), d.GetProperty("paymentsAmount").GetDecimal()))
            .ToList();

        Assert.Equal([("2026-11-30", 0, 0m), ("2026-12-01", 1, 10m), ("2026-12-02", 2, 20m)], daily);
    }
}
