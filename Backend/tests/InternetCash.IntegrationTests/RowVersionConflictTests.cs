using InternetCash.Application.Abstractions;
using InternetCash.Domain;
using InternetCash.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.IntegrationTests;

/// <summary>
/// Concurrencia optimista con <c>rowversion</c> en SQL Server real. Gestor y administrador modifican turnos y contratos
/// sin el bloqueo de la sesión de caja, así que dos usuarios pueden leer la misma fila y guardar uno detrás de otro.
/// Las operaciones leen y guardan dentro de una sola llamada, de modo que una carrera por HTTP no sería determinista.
/// Aquí dos contextos leen la misma versión, el primero guarda y el segundo debe recibir
/// <see cref="DbUpdateConcurrencyException"/> sin pisar el primer cambio. Los servicios la convierten en 409
/// (<c>SaveConcurrentAsync</c>) y <c>AppExceptionHandler</c> responde 409 si llega sin convertir.
/// </summary>
[Collection(SqlServerCollection.Name)]
public class RowVersionConflictTests(SqlServerFixture sql)
{
    [Fact]
    public async Task Stale_turn_update_is_rejected_and_keeps_the_first_change()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var turnId = await s.NewTurnAsync();

        using var first = factory.Services.CreateScope();
        using var second = factory.Services.CreateScope();
        var db1 = first.ServiceProvider.GetRequiredService<IAppDbContext>();
        var db2 = second.ServiceProvider.GetRequiredService<IAppDbContext>();
        var turn1 = await db1.Turns.SingleAsync(t => t.TurnId == turnId);
        var turn2 = await db2.Turns.SingleAsync(t => t.TurnId == turnId);

        turn1.CancelBySupervisor();
        await db1.SaveChangesAsync();
        turn2.Delete(); // sigue viendo el turno pendiente: sin rowversion lo borraría ya anulado
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => db2.SaveChangesAsync());

        using var check = factory.Services.CreateScope();
        var stored = await check.ServiceProvider.GetRequiredService<AppDbContext>().Turns.IgnoreQueryFilters()
            .AsNoTracking().SingleAsync(t => t.TurnId == turnId);
        Assert.Equal(TurnStatuses.Cancelled, stored.StatusId);
        Assert.False(stored.IsDeleted);
    }

    [Fact]
    public async Task Stale_contract_update_is_rejected_and_keeps_the_first_change()
    {
        await using var factory = new ApiFactory(sql);
        var s = await CashScenario.CreateAsync(factory);
        var (_, _, contractId) = await s.ReadyToPayAsync();

        using var first = factory.Services.CreateScope();
        using var second = factory.Services.CreateScope();
        var db1 = first.ServiceProvider.GetRequiredService<IAppDbContext>();
        var db2 = second.ServiceProvider.GetRequiredService<IAppDbContext>();
        var contract1 = await db1.Contracts.SingleAsync(c => c.ContractId == contractId);
        var contract2 = await db2.Contracts.SingleAsync(c => c.ContractId == contractId);
        var otherMethod = contract2.MethodPaymentId == 1 ? 2 : 1;

        contract1.Cancel(DateTime.UtcNow);
        await db1.SaveChangesAsync();
        contract2.ChangePaymentMethod(otherMethod); // sigue viendo el contrato activo
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => db2.SaveChangesAsync());

        using var check = factory.Services.CreateScope();
        var stored = await check.ServiceProvider.GetRequiredService<AppDbContext>().Contracts
            .AsNoTracking().SingleAsync(c => c.ContractId == contractId);
        Assert.Equal(ContractStatuses.Cancelled, stored.StatusId);
        Assert.Equal(contract1.MethodPaymentId, stored.MethodPaymentId);
    }
}
