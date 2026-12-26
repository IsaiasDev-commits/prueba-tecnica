using System.Net.Http.Json;
using System.Text.Json;
using InternetCash.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.IntegrationTests;

/// <summary>
/// Escenario de caja por HTTP: un gestor, dos cajeros asignados a una caja, un servicio y un cliente. Sirve a las
/// pruebas de pagos y de concurrencia (antes en <c>Backend/tests/concurrency/concurrency-check.mjs</c>, fuera de CI).
/// </summary>
internal sealed class CashScenario
{
    public const string Password = "Prueba2025X";

    public required ApiFactory Factory { get; init; }
    public required HttpClient Admin { get; init; }
    public required HttpClient Manager { get; init; }
    public required int CashId { get; init; }
    public required (int UserId, string Username) CashierA { get; init; }
    public required (int UserId, string Username) CashierB { get; init; }
    public required int ServiceId { get; init; }
    public required int ClientId { get; init; }

    public static async Task<CashScenario> CreateAsync(ApiFactory factory)
    {
        var admin = await factory.AdminClientAsync();
        var service = await PostAsync(admin, "/api/services", new
        {
            serviceName = "Plan pruebas",
            serviceDescription = "Plan de las pruebas de integración",
            speedMbps = 100,
            price = 25.50m,
            active = true,
            devices = new[] { "Router" },
        });
        var manager = await CreateUserAsync(admin, 2, "gestorit1");
        var a = await CreateUserAsync(admin, 3, "cajeroit1");
        var b = await CreateUserAsync(admin, 3, "cajeroit2");
        var managerClient = factory.ClientWithToken(await ApiFactory.LoginAsync(factory.CreateClient(), manager.Username, Password));
        var cash = await PostAsync(managerClient, "/api/cashes", new { cashDescription = "Caja pruebas", active = true });
        var cashId = cash.GetProperty("cashId").GetInt32();
        await PostAsync(managerClient, $"/api/cashes/{cashId}/users", new { userId = a.UserId });
        await PostAsync(managerClient, $"/api/cashes/{cashId}/users", new { userId = b.UserId });

        // El cliente se inserta directamente: la identificación de prueba no necesita pasar el dígito verificador.
        await SqlAsync(factory, """
            INSERT client (name, lastname, identification, email, phonenumber, address, referenceaddress, active, creationdate, usercreate, isdeleted)
            VALUES (N'Cliente', N'Pruebas', '1700000001', N'cliente@it.local', '0991111111', N'Av. Principal 123 y Secundaria', N'Frente al parque central', 1, SYSUTCDATETIME(), 1, 0);
            """);
        var clientId = await ScalarAsync(factory, "SELECT clientid AS Value FROM dbo.client WHERE identification = '1700000001'");

        return new CashScenario
        {
            Factory = factory,
            Admin = admin,
            Manager = managerClient,
            CashId = cashId,
            CashierA = a,
            CashierB = b,
            ServiceId = service.GetProperty("serviceId").GetInt32(),
            ClientId = clientId,
        };
    }

    /// <summary>Cliente HTTP autenticado como el cajero (cada llamada es un inicio de sesión nuevo).</summary>
    public async Task<HttpClient> LoginAsync((int UserId, string Username) cashier) =>
        Factory.ClientWithToken(await ApiFactory.LoginAsync(Factory.CreateClient(), cashier.Username, Password));

    public async Task<int> NewTurnAsync() =>
        (await PostAsync(Manager, "/api/turns", new { cashId = CashId, attentionTypeId = "AC" })).GetProperty("turnId").GetInt32();

    /// <summary>Abre la caja con el cajero, crea un turno, lo llama y contrata el servicio: listo para cobrar.</summary>
    public async Task<(HttpClient Cashier, int TurnId, int ContractId)> ReadyToPayAsync()
    {
        var cashier = await LoginAsync(CashierA);
        await PostAsync(cashier, $"/api/cashes/{CashId}/open", null);
        var turnId = await NewTurnAsync();
        await PostAsync(cashier, $"/api/turns/{turnId}/call", null);
        var contract = await PostAsync(cashier, "/api/contracts",
            new { turnId, clientId = ClientId, serviceId = ServiceId, methodPaymentId = 1, termMonths = 12 });
        return (cashier, turnId, contract.GetProperty("contractId").GetInt32());
    }

    public static async Task<JsonElement> PostAsync(HttpClient client, string url, object? body)
    {
        var response = await client.PostAsJsonAsync(url, body);
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException($"POST {url} → {(int)response.StatusCode} {await response.Content.ReadAsStringAsync()}");
        var text = await response.Content.ReadAsStringAsync();
        return text.Length == 0 ? default : JsonDocument.Parse(text).RootElement.Clone();
    }

    public static async Task SqlAsync(ApiFactory factory, string command)
    {
        using var scope = factory.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.ExecuteSqlRawAsync(command);
    }

    /// <summary>Consulta escalar entera; la columna debe llamarse <c>Value</c>.</summary>
    public static async Task<int> ScalarAsync(ApiFactory factory, string query)
    {
        using var scope = factory.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.SqlQueryRaw<int>(query).SingleAsync();
    }

    public static async Task<string?> TextAsync(ApiFactory factory, string query)
    {
        using var scope = factory.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.SqlQueryRaw<string>(query).SingleOrDefaultAsync();
    }

    private static async Task<(int UserId, string Username)> CreateUserAsync(HttpClient admin, int rolId, string username)
    {
        var user = await PostAsync(admin, "/api/users",
            new { username, fullName = $"Usuario {username}", email = $"{username}@it.local", password = Password, rolId });
        return (user.GetProperty("userId").GetInt32(), username);
    }
}
