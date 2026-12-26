using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Contracts;
using InternetCash.Application.Dtos.Payments;
using InternetCash.Application.Dtos.Turns;
using InternetCash.Application.Services;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Infrastructure.Services.Documents;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InternetCash.Tests;

public class CashFlowTests
{
    private sealed class Flow : IDisposable
    {
        public TestContext T { get; } = new();
        public CashAppService Cashes { get; }
        public TurnAppService Turns { get; }
        public ContractAppService Contracts { get; }
        public PaymentAppService Payments { get; }
        public int CashId { get; }
        public int ClientId { get; }

        public Flow()
        {
            var guard = T.Guard;
            Cashes = new CashAppService(T.Db, T.Current, T.Sp, T.Clock, new CashSessionAppService(T.Db, T.Current, T.Clock));
            Turns = new TurnAppService(T.Db, T.Current, T.Sp, guard, T.Clock);
            Contracts = new ContractAppService(T.Db, T.Current, T.Sp, guard, T.Clock);
            Payments = new PaymentAppService(T.Db, T.Current, guard, T.Clock, new PdfReceiptRenderer(), Options.Create(new AppOptions()));

            var cash = new Cash { CashDescription = "Caja 1", Active = true };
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
            T.Db.Cashes.Add(cash);
            T.Db.Clients.Add(client);
            T.Db.Services.AddRange(
                new Service { ServiceId = 1, ServiceName = "Plan 100", ServiceDescription = "Fibra", SpeedMbps = 100, Price = 20m, Active = true },
                new Service { ServiceId = 2, ServiceName = "Plan 300", ServiceDescription = "Fibra", SpeedMbps = 300, Price = 30m, Active = true });
            T.Db.SaveChanges();
            CashId = cash.CashId;
            ClientId = client.ClientId;
        }

        public async Task<int> CashierAttendsNewTurnAsync(string type)
        {
            T.Act(T.Manager, Roles.Manager);
            var turn = await Turns.CreateAsync(new CreateTurnRequest(CashId, type));
            T.Act(T.Cashier, Roles.Cashier);
            await Cashes.OpenSessionAsync(CashId);
            await Turns.CallAsync(turn.TurnId);
            return turn.TurnId;
        }

        public void Dispose() => T.Dispose();
    }

    [Fact]
    public async Task Max_two_cashiers_per_cash()
    {
        using var f = new Flow();
        f.T.Act(f.T.Manager, Roles.Manager);
        await f.Cashes.AssignUserAsync(f.CashId, f.T.Cashier.UserId);
        await f.Cashes.AssignUserAsync(f.CashId, f.T.Cashier2.UserId);
        var third = new User { Username = "cajero2099", FullName = "x", Email = "x@test.local", Password = "x", RolId = Roles.CashierId, StatusId = UserStatuses.Active };
        f.T.Db.Users.Add(third);
        await f.T.Db.SaveChangesAsync();
        await Assert.ThrowsAsync<ConflictException>(() => f.Cashes.AssignUserAsync(f.CashId, third.UserId));
    }

    [Fact]
    public async Task Turn_codes_follow_attention_type()
    {
        using var f = new Flow();
        f.T.Act(f.T.Manager, Roles.Manager);
        await f.Cashes.AssignUserAsync(f.CashId, f.T.Cashier.UserId);
        Assert.Equal("AC0001", (await f.Turns.CreateAsync(new CreateTurnRequest(f.CashId, "AC"))).Description);
        Assert.Equal("AC0002", (await f.Turns.CreateAsync(new CreateTurnRequest(f.CashId, "AC"))).Description);
        Assert.Equal("PS0001", (await f.Turns.CreateAsync(new CreateTurnRequest(f.CashId, "PS"))).Description);
    }

    [Fact]
    public async Task Two_cashiers_cannot_operate_same_cash_simultaneously()
    {
        using var f = new Flow();
        f.T.Act(f.T.Manager, Roles.Manager);
        await f.Cashes.AssignUserAsync(f.CashId, f.T.Cashier.UserId);
        await f.Cashes.AssignUserAsync(f.CashId, f.T.Cashier2.UserId);
        var turn = await f.Turns.CreateAsync(new CreateTurnRequest(f.CashId, "AC"));

        f.T.Act(f.T.Cashier, Roles.Cashier);
        await f.Cashes.OpenSessionAsync(f.CashId);

        f.T.Act(f.T.Cashier2, Roles.Cashier);
        await Assert.ThrowsAsync<ConflictException>(() => f.Cashes.OpenSessionAsync(f.CashId));
        // Sin sesión abierta no puede operar turnos de la caja
        await Assert.ThrowsAsync<ConflictException>(() => f.Turns.CallAsync(turn.TurnId));
    }

    [Fact]
    public async Task Contract_lifecycle_change_service_payment_method_cancel()
    {
        using var f = new Flow();
        f.T.Act(f.T.Manager, Roles.Manager);
        await f.Cashes.AssignUserAsync(f.CashId, f.T.Cashier.UserId);
        var turnId = await f.CashierAttendsNewTurnAsync("CS");

        var contract = await f.Contracts.CreateAsync(new CreateContractRequest(turnId, f.ClientId, 1, 1, 12));
        Assert.Equal(ContractStatuses.Current, contract.StatusId);

        // Cambio a mayor velocidad: el anterior queda SUS y el nuevo REN con la misma fecha fin
        var renewed = await f.Contracts.ChangeServiceAsync(contract.ContractId, new ChangeServiceRequest(turnId, 2));
        Assert.Equal(ContractStatuses.Renewal, renewed.StatusId);
        Assert.Equal(contract.EndDate, renewed.EndDate);
        Assert.Equal(contract.ContractId, renewed.PreviousContractId);
        Assert.Equal(ContractStatuses.Replaced, (await f.Contracts.GetAsync(contract.ContractId)).StatusId);

        // Cambio de forma de pago
        var changed = await f.Contracts.ChangePaymentMethodAsync(renewed.ContractId, new ChangePaymentMethodRequest(turnId, 2));
        Assert.Equal(2, changed.MethodPaymentId);

        // Pago (monto por defecto = precio del servicio)
        var payment = await f.Payments.CreateAsync(new CreatePaymentRequest(turnId, renewed.ContractId, null, null, null));
        Assert.Equal(30m, payment.Amount);

        // Cancelación: estado CAN y fecha fin actual
        f.T.Clock.UtcNow = f.T.Clock.UtcNow.AddHours(1);
        var cancelled = await f.Contracts.CancelAsync(renewed.ContractId, new CancelContractRequest(turnId, "Cambio de domicilio"));
        Assert.Equal(ContractStatuses.Cancelled, cancelled.StatusId);
        Assert.Equal(f.T.Clock.UtcNow, cancelled.EndDate);

        Assert.Equal(5, await f.T.Db.Attentions.CountAsync(a => a.TurnId == turnId));

        var finished = await f.Turns.FinishAsync(turnId);
        Assert.Equal(TurnStatuses.Attended, finished.StatusId);
    }

    [Fact]
    public async Task Change_service_requires_different_speed()
    {
        using var f = new Flow();
        f.T.Db.Services.Add(new Service { ServiceId = 3, ServiceName = "Plan 100 B", ServiceDescription = "Fibra", SpeedMbps = 100, Price = 25m, Active = true });
        await f.T.Db.SaveChangesAsync();
        f.T.Act(f.T.Manager, Roles.Manager);
        await f.Cashes.AssignUserAsync(f.CashId, f.T.Cashier.UserId);
        var turnId = await f.CashierAttendsNewTurnAsync("CS");
        var contract = await f.Contracts.CreateAsync(new CreateContractRequest(turnId, f.ClientId, 1, 1, 12));
        await Assert.ThrowsAsync<BusinessRuleException>(() =>
            f.Contracts.ChangeServiceAsync(contract.ContractId, new ChangeServiceRequest(turnId, 3)));
    }
    [Theory]
    [InlineData("")]
    [InlineData("con espacios")]
    [InlineData("clave,doble")] // dos cabeceras Idempotency-Key llegan unidas por comas
    public async Task Payment_with_a_malformed_idempotency_key_is_rejected_before_any_change(string key)
    {
        using var f = new Flow();
        f.T.Act(f.T.Manager, Roles.Manager);
        await f.Cashes.AssignUserAsync(f.CashId, f.T.Cashier.UserId);
        var turnId = await f.CashierAttendsNewTurnAsync("CS");
        var contract = await f.Contracts.CreateAsync(new CreateContractRequest(turnId, f.ClientId, 1, 1, 12));

        var error = await Assert.ThrowsAsync<ValidationException>(() =>
            f.Payments.CreateAsync(new CreatePaymentRequest(turnId, contract.ContractId, null, null, null), key));

        Assert.Contains("Idempotency-Key", error.Errors.Keys);
        Assert.Equal(0, await f.T.Db.Payments.CountAsync());
    }

    [Fact]
    public void Voiding_a_payment_requires_a_reason_and_happens_once()
    {
        var now = new DateTime(2026, 12, 12, 15, 0, 0, DateTimeKind.Utc);
        var payment = new Payment { PaymentId = 1, Amount = 10m };

        Assert.Throws<ValidationException>(() => payment.Void(1, "   ", now));
        Assert.Throws<ValidationException>(() => payment.Void(1, new string('x', FieldLengths.Payments.VoidReason + 1), now));
        Assert.False(payment.IsVoided);

        payment.Void(7, "  Cobro duplicado ", now);
        Assert.True(payment.IsVoided);
        Assert.True(payment.IsDeleted);
        Assert.Equal((now, 7, "Cobro duplicado"), (payment.VoidedAt!.Value, payment.VoidedBy!.Value, payment.VoidReason));
        Assert.Throws<ConflictException>(() => payment.Void(1, "Otra vez", now));
    }
}
