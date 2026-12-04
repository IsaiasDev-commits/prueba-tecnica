using System.Text;
using System.Text.RegularExpressions;
using InternetCash.Application.Dtos;
using InternetCash.Application.Services;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InternetCash.Tests;

public class UserServiceTests
{
    private static UserAppService Service(TestContext t) => new(t.Db, t.Current, t.Hasher, t.Reader, t.Clock, t.Sessions);

    [Fact]
    public async Task Admin_creates_active_user()
    {
        using var t = new TestContext();
        var user = await Service(t).CreateAsync(new CreateUserRequest("cajero2030", "Cajero Nuevo", "c30@test.local", "Clave2030X", Roles.CashierId));
        Assert.Equal(UserStatuses.Active, user.StatusId);
        Assert.Equal(t.Admin.UserId, user.UserApproval);
    }

    [Fact]
    public async Task Manager_creates_pending_user_that_admin_approves()
    {
        using var t = new TestContext();
        t.Act(t.Manager, Roles.Manager);
        var user = await Service(t).CreateAsync(new CreateUserRequest("gestor2030", "Gestor Nuevo", "g30@test.local", "Clave2030X", Roles.ManagerId));
        Assert.Equal(UserStatuses.Pending, user.StatusId);
        Assert.Single(await Service(t).PendingAsync());

        t.Act(t.Admin, Roles.Admin);
        var approved = await Service(t).ApproveAsync(user.UserId);
        Assert.Equal(UserStatuses.Active, approved.StatusId);
        Assert.Equal(t.Admin.UserId, approved.UserApproval);
    }

    [Fact]
    public async Task Duplicate_username_is_rejected()
    {
        using var t = new TestContext();
        var ex = await Assert.ThrowsAsync<ValidationException>(() =>
            Service(t).CreateAsync(new CreateUserRequest("cajero2025", "Dup", "dup@test.local", "Clave2030X", Roles.CashierId)));
        Assert.Contains("username", ex.Errors.Keys);
    }

    [Fact]
    public async Task Cannot_create_admin_users()
    {
        using var t = new TestContext();
        var ex = await Assert.ThrowsAsync<ValidationException>(() =>
            Service(t).CreateAsync(new CreateUserRequest("admin2030", "Otro admin", "a30@test.local", "Clave2030X", Roles.AdminId)));
        Assert.Contains("rolId", ex.Errors.Keys);
    }

    [Fact]
    public async Task Logical_delete_hides_user_and_releases_cash()
    {
        using var t = new TestContext();
        t.Db.Cashes.Add(new Cash { CashId = 1, CashDescription = "Caja", Active = true });
        t.Db.UserCashes.Add(new UserCash { CashId = 1, UserId = t.Cashier.UserId, AssignedBy = t.Admin.UserId });
        await t.Db.SaveChangesAsync();

        await Service(t).DeleteAsync(t.Cashier.UserId);

        Assert.False(await t.Db.Users.AnyAsync(u => u.UserId == t.Cashier.UserId));
        Assert.True(await t.Db.Users.IgnoreQueryFilters().AnyAsync(u => u.UserId == t.Cashier.UserId && u.IsDeleted));
        Assert.False(await t.Db.UserCashes.AnyAsync());
    }

    [Fact]
    public async Task Bulk_csv_creates_valid_rows_and_reports_errors()
    {
        using var t = new TestContext();
        var csv = "username,fullname,email,password,rol\n" +
                  "cajero3001,Cajero Uno,c1@test.local,Clave3001X,CAJERO\n" +
                  "malo,Sin Numero,c2@test.local,Clave3001X,CAJERO\n" +
                  "gestor3001,Gestor Uno,g1@test.local,Clave3001X,GESTOR\n";
        var result = await Service(t).BulkCreateAsync(new MemoryStream(Encoding.UTF8.GetBytes(csv)), "users.csv");
        Assert.Equal(3, result.TotalRows);
        Assert.Equal(2, result.Created);
        Assert.Single(result.Errors);
        Assert.Equal(3, result.Errors[0].Row);
    }
}

public class AuthServiceTests
{
    private static AuthAppService Service(TestContext t) =>
        new(t.Db, t.Hasher, new JwtTokenService(Options.Create(new JwtOptions { Key = new string('k', 48) }), t.Clock),
            t.Email, t.Clock, t.AppOptions, t.Sessions);

    [Fact]
    public async Task Login_creates_session_and_token()
    {
        using var t = new TestContext();
        var response = await Service(t).LoginAsync(new LoginRequest("cajero2025", TestContext.Password), "127.0.0.1");
        Assert.False(string.IsNullOrEmpty(response.Token));
        Assert.Equal(Roles.Cashier, response.User.RolName);
        Assert.Equal(1, await t.Db.UserSessions.CountAsync(s => s.Active));
    }

    [Fact]
    public async Task Three_failed_attempts_block_user()
    {
        using var t = new TestContext();
        var auth = Service(t);
        await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2025", "Mala1234"), null));
        await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2025", "Mala1234"), null));
        // El tercer fallo bloquea la cuenta sin anunciarlo (misma respuesta que credenciales incorrectas: sin enumeración).
        await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2025", "Mala1234"), null));
        var user = await t.Db.Users.AsNoTracking().FirstAsync(u => u.UserId == t.Cashier.UserId);
        Assert.Equal(UserStatuses.Blocked, user.StatusId);
        // Ni siquiera la contraseña correcta permite entrar, y la respuesta es la misma (la cuenta bloqueada no es un
        // oráculo de contraseñas); se desbloquea con la recuperación de contraseña.
        await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2025", TestContext.Password), null));
    }

    [Fact]
    public async Task Pending_user_learns_its_status_only_with_the_correct_password()
    {
        using var t = new TestContext();
        var auth = Service(t);
        var pending = await t.Db.Users.FirstAsync(u => u.UserId == t.Cashier2.UserId);
        pending.StatusId = UserStatuses.Pending;
        await t.Db.SaveChangesAsync();

        await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2026", "Mala1234"), null));
        var ex = await Assert.ThrowsAsync<ForbiddenException>(() => auth.LoginAsync(new LoginRequest("cajero2026", TestContext.Password), null));
        Assert.Contains("pendiente", ex.Message);

        // Con los intentos agotados deja de informar el estado (también ante la contraseña correcta).
        await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2026", "Mala1234"), null));
        await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2026", "Mala1234"), null));
        await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2026", TestContext.Password), null));
        Assert.Equal(UserStatuses.Pending, (await t.Db.Users.AsNoTracking().FirstAsync(u => u.UserId == t.Cashier2.UserId)).StatusId);
    }

    [Fact]
    public async Task Login_does_not_reveal_whether_a_user_exists_or_its_status()
    {
        using var t = new TestContext();
        var auth = Service(t);
        var blocked = await t.Db.Users.FirstAsync(u => u.UserId == t.Cashier2.UserId);
        blocked.StatusId = UserStatuses.Blocked;
        await t.Db.SaveChangesAsync();

        var missing = await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("noexiste2025", "Mala1234"), null));
        var wrong = await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2025", "Mala1234"), null));
        var wrongBlocked = await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2026", "Mala1234"), null));
        Assert.Equal(missing.Message, wrong.Message);
        Assert.Equal(missing.Message, wrongBlocked.Message);
    }

    [Fact]
    public async Task Password_recovery_sends_email_and_resets_password()
    {
        using var t = new TestContext();
        var auth = Service(t);
        await auth.ForgotPasswordAsync(new ForgotPasswordRequest(t.Cashier.Email));
        var mail = Assert.Single(t.Email.Sent);
        var token = Regex.Match(mail.Body, "token=([0-9a-f]+)").Groups[1].Value;

        await auth.ResetPasswordAsync(new ResetPasswordRequest(token, "NuevaClave9"));
        var response = await auth.LoginAsync(new LoginRequest("cajero2025", "NuevaClave9"), null);
        Assert.NotNull(response.Token);

        // El token es de un solo uso
        await Assert.ThrowsAsync<BusinessRuleException>(() => auth.ResetPasswordAsync(new ResetPasswordRequest(token, "OtraClave9")));
    }

    [Fact]
    public async Task Forgot_password_does_not_reveal_unknown_email()
    {
        using var t = new TestContext();
        await Service(t).ForgotPasswordAsync(new ForgotPasswordRequest("nadie@test.local"));
        Assert.Empty(t.Email.Sent);
    }
}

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
        var service = new ClientAppService(t.Db, t.Current, t.Reader, t.Clock);
        await service.CreateAsync(Valid());
        var ex = await Assert.ThrowsAsync<ValidationException>(() => service.CreateAsync(Valid()));
        Assert.Contains("identification", ex.Errors.Keys);
        Assert.Equal("0912345678", (await service.GetByIdentificationAsync("0912345678")).Identification);
    }

    [Fact]
    public async Task Invalid_client_data_is_rejected()
    {
        using var t = new TestContext();
        var service = new ClientAppService(t.Db, t.Current, t.Reader, t.Clock);
        var ex = await Assert.ThrowsAsync<ValidationException>(() =>
            service.CreateAsync(Valid() with { PhoneNumber = "0812345678", Address = "corta", Identification = "12AB" }));
        Assert.Contains("phoneNumber", ex.Errors.Keys);
        Assert.Contains("address", ex.Errors.Keys);
        Assert.Contains("identification", ex.Errors.Keys);
    }
}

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
            Cashes = new CashAppService(T.Db, T.Current, T.Sp, T.Clock);
            Turns = new TurnAppService(T.Db, T.Current, T.Sp, guard, T.Clock);
            Contracts = new ContractAppService(T.Db, T.Current, T.Sp, guard, T.Clock);
            Payments = new PaymentAppService(T.Db, T.Current, guard, T.Clock);

            var cash = new Cash { CashDescription = "Caja 1", Active = true };
            var client = new Client
            {
                Name = "Ana", LastName = "Loor", Identification = "0102030405", Email = "ana@test.local", PhoneNumber = "0990000000",
                Address = "Av. Principal 123 y Secundaria", ReferenceAddress = "Frente al parque central", Active = true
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
}
