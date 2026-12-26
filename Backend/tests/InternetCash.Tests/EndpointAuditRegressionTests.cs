using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Cashes;
using InternetCash.Application.Dtos.InternetServices;
using InternetCash.Application.Dtos.Payments;
using InternetCash.Application.Dtos.Turns;
using InternetCash.Application.Services;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Infrastructure.Services.Documents;
using Microsoft.Extensions.Options;

namespace InternetCash.Tests;

/// <summary>
/// Regresión de los defectos hallados en la auditoría de endpoints (AUDIT_REPORT.md).
/// Los defectos de concurrencia (login simultáneo, altas duplicadas simultáneas) dependen de bloqueos e índices de
/// SQL Server y se verifican contra la API real con audit/endpoint-audit.mjs.
/// </summary>
public class EndpointAuditRegressionTests
{
    private sealed class Env : IDisposable
    {
        public TestContext T { get; } = new();
        public CashAppService Cashes { get; }
        public TurnAppService Turns { get; }
        public PaymentAppService Payments { get; }
        public int CashA { get; }
        public int CashB { get; }
        public int EmptyCash { get; }
        public int ContractId { get; }

        public Env()
        {
            Cashes = new CashAppService(T.Db, T.Current, T.Sp, T.Clock, new CashSessionAppService(T.Db, T.Current, T.Clock));
            Turns = new TurnAppService(T.Db, T.Current, T.Sp, T.Guard, T.Clock);
            Payments = new PaymentAppService(T.Db, T.Current, T.Guard, T.Clock, new PdfReceiptRenderer(), Options.Create(new AppOptions()));

            var a = new Cash { CashDescription = "Caja A", Active = true };
            var b = new Cash { CashDescription = "Caja B", Active = true };
            var empty = new Cash { CashDescription = "Caja sin cajeros", Active = true };
            T.Db.Cashes.AddRange(a, b, empty);
            var client = new Client
            {
                Name = "Ana",
                LastName = "Loor",
                Identification = "0102030405",
                Email = "ana@test.local",
                PhoneNumber = "0990000000",
                Address = "Av. Principal 123 y Secundaria",
                ReferenceAddress = "Frente al parque central",
                Active = true
            };
            T.Db.Clients.Add(client);
            T.Db.Services.Add(new Service { ServiceId = 1, ServiceName = "Plan 100", ServiceDescription = "Fibra", SpeedMbps = 100, Price = 20m, Active = true });
            T.Db.SaveChanges();
            T.Db.UserCashes.AddRange(
                new UserCash { CashId = a.CashId, UserId = T.Cashier.UserId, AssignedBy = T.Manager.UserId },
                new UserCash { CashId = b.CashId, UserId = T.Cashier2.UserId, AssignedBy = T.Manager.UserId });
            var contract = new Contract
            {
                StartDate = T.Clock.UtcNow,
                EndDate = T.Clock.UtcNow.AddMonths(12),
                ServiceId = 1,
                StatusId = ContractStatuses.Current,
                ClientId = client.ClientId,
                MethodPaymentId = 1,
                UserCreate = T.Cashier.UserId,
                CreationDate = T.Clock.UtcNow
            };
            T.Db.Contracts.Add(contract);
            T.Db.SaveChanges();
            CashA = a.CashId;
            CashB = b.CashId;
            EmptyCash = empty.CashId;
            ContractId = contract.ContractId;
        }

        public async Task<TurnDto> NewTurnAsync(int cashId)
        {
            T.Act(T.Manager, Roles.Manager);
            return await Turns.CreateAsync(new CreateTurnRequest(cashId, AttentionTypes.Payment));
        }

        /// <summary>El cajero 1 abre la caja A y atiende un turno nuevo.</summary>
        public async Task<int> CashierAttendsAsync()
        {
            var turn = await NewTurnAsync(CashA);
            T.Act(T.Cashier, Roles.Cashier);
            await Cashes.OpenSessionAsync(CashA);
            await Turns.CallAsync(turn.TurnId);
            return turn.TurnId;
        }

        public void Dispose() => T.Dispose();
    }

    [Fact]
    public async Task Payment_amount_that_rounds_to_zero_is_rejected()
    {
        using var e = new Env();
        var turnId = await e.CashierAttendsAsync();

        var ex = await Assert.ThrowsAsync<ValidationException>(() =>
            e.Payments.CreateAsync(new CreatePaymentRequest(turnId, e.ContractId, 0.001m, null, null)));
        Assert.Contains("amount", ex.Errors.Keys);
        Assert.Empty(e.T.Db.Payments);

        var ok = await e.Payments.CreateAsync(new CreatePaymentRequest(turnId, e.ContractId, 10.256m, null, null));
        Assert.Equal(10.26m, ok.Amount);
    }

    [Fact]
    public async Task Service_price_that_rounds_to_zero_is_rejected()
    {
        using var t = new TestContext();
        var services = new InternetServiceAppService(t.Db);
        var ex = await Assert.ThrowsAsync<ValidationException>(() =>
            services.CreateAsync(new ServiceRequest("Plan mínimo", "Prueba", 10, 0.001m, true, null)));
        Assert.Contains("price", ex.Errors.Keys);
    }

    [Fact]
    public async Task Turn_cannot_be_moved_to_a_cash_without_cashiers()
    {
        using var e = new Env();
        var turn = await e.NewTurnAsync(e.CashA);
        await Assert.ThrowsAsync<BusinessRuleException>(() => e.Turns.UpdateAsync(turn.TurnId, new UpdateTurnRequest(e.EmptyCash)));
        Assert.Equal(e.CashB, (await e.Turns.UpdateAsync(turn.TurnId, new UpdateTurnRequest(e.CashB))).CashId);
    }

    [Fact]
    public async Task Manager_cannot_cancel_a_turn_in_attention()
    {
        using var e = new Env();
        var turnId = await e.CashierAttendsAsync();

        e.T.Act(e.T.Manager, Roles.Manager);
        await Assert.ThrowsAsync<BusinessRuleException>(() => e.Turns.CancelAsync(turnId));
        Assert.Equal(TurnStatuses.InAttention, (await e.Turns.GetAsync(turnId)).StatusId);

        // Un turno pendiente sí lo puede anular el gestor.
        var pending = await e.NewTurnAsync(e.CashA);
        Assert.Equal(TurnStatuses.Cancelled, (await e.Turns.CancelAsync(pending.TurnId)).StatusId);
    }

    [Fact]
    public async Task Cashier_cannot_read_a_turn_of_an_unassigned_cash()
    {
        using var e = new Env();
        var foreign = await e.NewTurnAsync(e.CashB);
        var own = await e.NewTurnAsync(e.CashA);

        e.T.Act(e.T.Cashier, Roles.Cashier);
        await Assert.ThrowsAsync<NotFoundException>(() => e.Turns.GetAsync(foreign.TurnId));
        Assert.Equal(own.TurnId, (await e.Turns.GetAsync(own.TurnId)).TurnId);

        e.T.Act(e.T.Manager, Roles.Manager);
        Assert.Equal(foreign.TurnId, (await e.Turns.GetAsync(foreign.TurnId)).TurnId);
    }

    [Fact]
    public async Task Cash_with_pending_turns_cannot_be_deactivated_until_they_are_reassigned()
    {
        using var e = new Env();
        var turn = await e.NewTurnAsync(e.CashA);

        // Con un turno pendiente no se puede desactivar; editar la descripción (sigue activa) sí está permitido.
        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => e.Cashes.UpdateAsync(e.CashA, new CashRequest("Caja A", false)));
        Assert.Contains("turnos pendientes o en atención", ex.Message);
        Assert.True((await e.Cashes.UpdateAsync(e.CashA, new CashRequest("Caja A renombrada", true))).Active);

        // La reasignación sigue funcionando y, una vez sin turnos, la caja se desactiva.
        Assert.Equal(e.CashB, (await e.Turns.UpdateAsync(turn.TurnId, new UpdateTurnRequest(e.CashB))).CashId);
        Assert.False((await e.Cashes.UpdateAsync(e.CashA, new CashRequest("Caja A renombrada", false))).Active);
    }

    [Fact]
    public async Task Cash_with_a_turn_in_attention_cannot_be_deactivated()
    {
        using var e = new Env();
        var turnId = await e.CashierAttendsAsync();
        // Se cierra la sesión de caja directamente en la BD (la API no lo permite con un turno EAT) para aislar
        // la regla de turnos en atención de la regla de sesión abierta.
        foreach (var s in e.T.Db.CashSessions.Where(s => s.EndDate == null)) s.EndDate = e.T.Clock.UtcNow;
        await e.T.Db.SaveChangesAsync();

        e.T.Act(e.T.Manager, Roles.Manager);
        await Assert.ThrowsAsync<BusinessRuleException>(() => e.Cashes.UpdateAsync(e.CashA, new CashRequest("Caja A", false)));
        Assert.Equal(TurnStatuses.InAttention, (await e.Turns.GetAsync(turnId)).StatusId);
    }

    [Fact]
    public async Task Dashboard_operations_exclude_logically_deleted_records()
    {
        using var e = new Env();
        var t = e.T;
        var deletedCash = new Cash { CashDescription = "Caja eliminada", Active = false, IsDeleted = true };
        t.Db.Cashes.Add(deletedCash);
        t.Db.Payments.AddRange(
            new Payment { PaymentDate = t.Clock.UtcNow, ClientId = 1, ContractId = e.ContractId, Amount = 20m, MethodPaymentId = 1, UserCashierId = t.Cashier.UserId },
            new Payment { PaymentDate = t.Clock.UtcNow, ClientId = 1, ContractId = e.ContractId, Amount = 99m, MethodPaymentId = 1, UserCashierId = t.Cashier.UserId, IsDeleted = true });
        // Usuario creado por el gestor y rechazado (eliminado lógicamente): sí cuenta como "usuario creado".
        t.Db.Users.Add(new User
        {
            Username = "rechazado01",
            FullName = "Rechazado",
            Email = "r@test.local",
            Password = "x",
            RolId = Roles.CashierId,
            StatusId = UserStatuses.Inactive,
            CreationDate = t.Clock.UtcNow,
            UserCreate = t.Manager.UserId,
            IsDeleted = true
        });
        await t.Db.SaveChangesAsync();

        var dashboard = new DashboardAppService(t.Db, t.Clock);
        var ops = await dashboard.OperationsAsync(t.Clock.Today, t.Clock.Today);

        Assert.DoesNotContain(ops.Cashes, c => c.CashId == deletedCash.CashId);
        Assert.DoesNotContain(ops.Cashiers, c => c.Username == "rechazado01");
        var cashier = Assert.Single(ops.Cashiers, c => c.UserId == t.Cashier.UserId);
        Assert.Equal(1, cashier.Payments);
        Assert.Equal(20m, cashier.PaymentsAmount);
        Assert.Equal(1, Assert.Single(ops.Managers, m => m.UserId == t.Manager.UserId).UsersCreated);
    }
}
