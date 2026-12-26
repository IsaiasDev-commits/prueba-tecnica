using InternetCash.Application.Dtos.Clients;
using InternetCash.Application.Services;
using InternetCash.Domain;
using InternetCash.Domain.Exceptions;

namespace InternetCash.Tests;

public class ClientServiceTests
{
    private static ClientRequest Valid(string identification = "0912345678") =>
        new("Juan", "Pérez", identification, "juan@test.local", "0991234567",
            "Av. Principal 123 y Calle Secundaria", "Frente al parque central del barrio");

    [Fact]
    public async Task Client_can_register_only_once()
    {
        using var t = new TestContext();
        t.Act(t.Cashier, Roles.Cashier);
        var service = new ClientAppService(t.Db, t.Current, t.Clock);
        await service.CreateAsync(Valid());
        var ex = await Assert.ThrowsAsync<ValidationException>(() => service.CreateAsync(Valid()));
        Assert.Contains("identification", ex.Errors.Keys);
        Assert.Equal("0912345678", (await service.GetByIdentificationAsync("0912345678")).Identification);
    }

    [Fact]
    public async Task Invalid_client_data_is_rejected()
    {
        using var t = new TestContext();
        var service = new ClientAppService(t.Db, t.Current, t.Clock);
        var ex = await Assert.ThrowsAsync<ValidationException>(() =>
            service.CreateAsync(Valid() with { PhoneNumber = "0812345678", Address = "corta", Identification = "12AB" }));
        Assert.Contains("phoneNumber", ex.Errors.Keys);
        Assert.Contains("address", ex.Errors.Keys);
        Assert.Contains("identification", ex.Errors.Keys);
    }
}
