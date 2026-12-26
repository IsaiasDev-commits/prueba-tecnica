using System.Text.RegularExpressions;
using InternetCash.Api.Infrastructure;
using InternetCash.Application.Dtos.Auth;
using InternetCash.Application.Dtos.Catalogs;
using InternetCash.Application.Dtos.Turns;
using InternetCash.Application.Dtos.Users;
using InternetCash.Application.Services;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Infrastructure.Services.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;

namespace InternetCash.Tests;

/// <summary>Pruebas de regresión de los hallazgos de la auditoría final.</summary>
public class AuditRegressionTests
{
    private static UserAppService Users(TestContext t) => new(t.Db, t.Current, t.Hasher, t.Clock, t.Sessions);

    private static AuthAppService Auth(TestContext t, Microsoft.EntityFrameworkCore.DbContext? db = null)
    {
        var context = (InternetCash.Infrastructure.Persistence.AppDbContext?)db ?? t.Db;
        return new AuthAppService(context, t.Hasher,
            new JwtTokenService(Options.Create(new JwtOptions { Key = new string('k', 48) }), t.Clock),
            t.Email, t.Clock, t.AppOptions, new SessionTerminator(context, t.Clock, new InMemoryStoredProcedures(context)));
    }

    /// <summary>Cajero con sesión de login, caja abierta y un turno EAT. Devuelve (sessionId, cashId, turnId).</summary>
    private static async Task<(Guid SessionId, int CashId, int TurnId)> CashierAttendingAsync(TestContext t)
    {
        var login = await Auth(t).LoginAsync(new LoginRequest(t.Cashier.Username, TestContext.Password), null);
        var sessionId = (await t.Db.UserSessions.SingleAsync(s => s.UserId == t.Cashier.UserId && s.Active)).SessionId;
        Assert.NotNull(login.Response.Token);

        var cash = new Cash { CashDescription = "Caja Auditoría", Active = true };
        t.Db.Cashes.Add(cash);
        t.Db.UserCashes.Add(new UserCash { Cash = cash, UserId = t.Cashier.UserId, AssignedBy = t.Manager.UserId });
        await t.Db.SaveChangesAsync();

        var cashes = new CashAppService(t.Db, t.Current, t.Sp, t.Clock, new CashSessionAppService(t.Db, t.Current, t.Clock));
        var turns = new TurnAppService(t.Db, t.Current, t.Sp, t.Guard, t.Clock);
        t.Act(t.Manager, Roles.Manager);
        var turn = await turns.CreateAsync(new CreateTurnRequest(cash.CashId, "AC"));
        t.Act(t.Cashier, Roles.Cashier);
        await cashes.OpenSessionAsync(cash.CashId);
        await turns.CallAsync(turn.TurnId);
        t.Db.ChangeTracker.Clear();
        return (sessionId, cash.CashId, turn.TurnId);
    }

    private static async Task AssertReleasedAsync(TestContext t, int turnId, Guid? sessionId = null)
    {
        t.Db.ChangeTracker.Clear();
        var turn = await t.Db.Turns.SingleAsync(x => x.TurnId == turnId);
        Assert.Equal(TurnStatuses.Pending, turn.StatusId);   // vuelve a la cola, no queda abandonado en EAT
        Assert.Null(turn.UserCashierId);
        Assert.False(await t.Db.CashSessions.AnyAsync(s => s.UserId == t.Cashier.UserId && s.EndDate == null));
        if (sessionId is { } id) Assert.False((await t.Db.UserSessions.SingleAsync(s => s.SessionId == id)).Active);
    }

    // ---------- 1. Cambio de rol o contraseña invalida sesiones / JWT ----------
    [Fact]
    public async Task Role_change_invalidates_sessions()
    {
        using var t = new TestContext();
        var (sessionId, _, turnId) = await CashierAttendingAsync(t);
        t.Act(t.Admin, Roles.Admin);
        await Users(t).UpdateAsync(t.Cashier.UserId,
            new UpdateUserRequest(t.Cashier.Username, "Ahora gestor", t.Cashier.Email, Roles.ManagerId, null));

        Assert.False(await Auth(t).ValidateSessionAsync(sessionId, t.Cashier.UserId)); // el JWT anterior deja de ser válido
        await AssertReleasedAsync(t, turnId, sessionId);
    }

    [Fact]
    public async Task Password_change_invalidates_sessions()
    {
        using var t = new TestContext();
        var login = await Auth(t).LoginAsync(new LoginRequest(t.Manager.Username, TestContext.Password), null);
        var sessionId = (await t.Db.UserSessions.SingleAsync(s => s.UserId == t.Manager.UserId && s.Active)).SessionId;
        Assert.True(await Auth(t).ValidateSessionAsync(sessionId, t.Manager.UserId));

        await Users(t).UpdateAsync(t.Manager.UserId,
            new UpdateUserRequest(t.Manager.Username, t.Manager.FullName, t.Manager.Email, Roles.ManagerId, "OtraClave2026"));

        Assert.False(await Auth(t).ValidateSessionAsync(sessionId, t.Manager.UserId));
        Assert.NotNull(login.Response.Token);
    }

    [Fact]
    public async Task Update_without_role_or_password_change_keeps_session()
    {
        using var t = new TestContext();
        await Auth(t).LoginAsync(new LoginRequest(t.Manager.Username, TestContext.Password), null);
        var sessionId = (await t.Db.UserSessions.SingleAsync(s => s.UserId == t.Manager.UserId && s.Active)).SessionId;

        await Users(t).UpdateAsync(t.Manager.UserId,
            new UpdateUserRequest(t.Manager.Username, "Nombre corregido", t.Manager.Email, Roles.ManagerId, null));

        Assert.True(await Auth(t).ValidateSessionAsync(sessionId, t.Manager.UserId));
    }

    // ---------- 2. Turnos EAT no quedan abandonados ----------
    [Fact]
    public async Task Logout_returns_turn_in_attention_to_queue()
    {
        using var t = new TestContext();
        var (sessionId, _, turnId) = await CashierAttendingAsync(t);
        await Auth(t).LogoutAsync(t.Cashier.UserId, sessionId);
        await AssertReleasedAsync(t, turnId, sessionId);
    }

    [Fact]
    public async Task Deactivating_cashier_returns_turn_in_attention_to_queue()
    {
        using var t = new TestContext();
        var (sessionId, _, turnId) = await CashierAttendingAsync(t);
        t.Act(t.Admin, Roles.Admin);
        await Users(t).ChangeStatusAsync(t.Cashier.UserId, new ChangeUserStatusRequest(UserStatuses.Inactive));
        await AssertReleasedAsync(t, turnId, sessionId);
    }

    [Fact]
    public async Task New_login_returns_previous_turn_in_attention_to_queue()
    {
        using var t = new TestContext();
        var (sessionId, _, turnId) = await CashierAttendingAsync(t);
        await Auth(t).LoginAsync(new LoginRequest(t.Cashier.Username, TestContext.Password), null);
        await AssertReleasedAsync(t, turnId, sessionId);
    }

    // ---------- 3. Exclusividad transaccional de operaciones de caja ----------
    [Fact]
    public async Task Cash_operation_after_logout_is_rejected()
    {
        using var t = new TestContext();
        var (sessionId, _, turnId) = await CashierAttendingAsync(t);
        await Auth(t).LogoutAsync(t.Cashier.UserId, sessionId);

        var turns = new TurnAppService(t.Db, t.Current, t.Sp, t.Guard, t.Clock);
        await Assert.ThrowsAsync<ConflictException>(() => turns.CallAsync(turnId));
        await Assert.ThrowsAsync<ConflictException>(() => turns.FinishAsync(turnId));
    }

    [Fact]
    public async Task Turn_operations_require_the_cash_session_lock()
    {
        using var t = new TestContext();
        var (_, cashId, turnId) = await CashierAttendingAsync(t);

        // Otro cajero (sin sesión en la caja) no obtiene el bloqueo
        t.Act(t.Cashier2, Roles.Cashier);
        await Assert.ThrowsAsync<ConflictException>(() => t.Guard.BeginAsync(cashId, CancellationToken.None));
        await Assert.ThrowsAsync<ConflictException>(() => t.Guard.BeginTurnAsync(turnId, true, CancellationToken.None));

        // El titular sí, y la verificación de "en atención" se hace dentro del bloqueo
        t.Act(t.Cashier, Roles.Cashier);
        await using var op = await t.Guard.BeginTurnAsync(turnId, requireInAttention: true, CancellationToken.None);
        Assert.Equal(TurnStatuses.InAttention, op.Turn!.StatusId);
    }

    // ---------- 4. Token de recuperación: consumo atómico y de un solo uso ----------
    [Fact]
    public async Task Reset_token_cannot_be_consumed_twice_concurrently()
    {
        using var t = new TestContext();
        await Auth(t).ForgotPasswordAsync(new ForgotPasswordRequest(t.Cashier.Email));
        var token = Regex.Match(t.Email.Sent.Single().Body, "token=([0-9a-f]+)").Groups[1].Value;

        // Petición B lee el token (aún sin usar) antes de que la petición A lo consuma
        using var dbB = t.NewDbContext();
        var pending = await dbB.PasswordResets.Include(p => p.User).SingleAsync();
        Assert.Null(pending.UsedAt);

        await Auth(t).ResetPasswordAsync(new ResetPasswordRequest(token, "PrimeraClave1"));          // A gana
        var loser = await Assert.ThrowsAsync<BusinessRuleException>(() =>
            Auth(t, dbB).ResetPasswordAsync(new ResetPasswordRequest(token, "SegundaClave2")));     // B pierde
        Assert.Contains("inválido", loser.Message);

        t.Db.ChangeTracker.Clear();
        var user = await t.Db.Users.SingleAsync(u => u.UserId == t.Cashier.UserId);
        Assert.True(t.Hasher.Verify("PrimeraClave1", user.Password));   // la contraseña de B no se aplicó
        Assert.False(t.Hasher.Verify("SegundaClave2", user.Password));
    }

    // ---------- 6. CRUD de tipos de atención ----------
    [Fact]
    public async Task Deleted_attention_type_can_be_created_again()
    {
        using var t = new TestContext();
        var catalogs = new CatalogAppService(t.Db);
        await catalogs.CreateAttentionTypeAsync(new AttentionTypeRequest("ZQ", "Reclamos"));
        await Assert.ThrowsAsync<ValidationException>(() => catalogs.CreateAttentionTypeAsync(new AttentionTypeRequest("ZQ", "Duplicado")));

        await catalogs.DeleteAttentionTypeAsync("ZQ");
        await Assert.ThrowsAsync<NotFoundException>(() => catalogs.GetAttentionTypeAsync("ZQ"));

        var restored = await catalogs.CreateAttentionTypeAsync(new AttentionTypeRequest("ZQ", "Reclamos técnicos"));
        Assert.Equal("Reclamos técnicos", (await catalogs.GetAttentionTypeAsync("ZQ")).Description);
        Assert.Equal("ZQ", restored.Id);
    }

    // ---------- 7. Credenciales de desarrollo ----------
    private sealed class Env(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;
        public string ApplicationName { get; set; } = "InternetCash";
        public string ContentRootPath { get; set; } = ".";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private static IConfiguration Config(string jwt, string admin, string conn) =>
        new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Jwt:Key"] = jwt,
            ["Seed:AdminPassword"] = admin,
            ["ConnectionStrings:Default"] = conn
        }).Build();

    [Fact]
    public void Development_credentials_are_rejected_outside_development()
    {
        var dev = Config(DevelopmentCredentials.JwtKeys[1], DevelopmentCredentials.AdminPassword,
            "Server=sqlserver;User Id=sa;Password=InternetCash#2025");

        var ex = Assert.Throws<InvalidOperationException>(() =>
            DevelopmentCredentials.EnsureNotUsedOutsideDevelopment(new Env(Environments.Production), dev));
        Assert.Contains("Jwt:Key", ex.Message);
        Assert.Contains("Seed:AdminPassword", ex.Message);
        Assert.Contains("ConnectionStrings", ex.Message);

        // En Development se permiten
        DevelopmentCredentials.EnsureNotUsedOutsideDevelopment(new Env(Environments.Development), dev);
        // En producción con credenciales propias arranca
        DevelopmentCredentials.EnsureNotUsedOutsideDevelopment(new Env(Environments.Production),
            Config(new string('x', 40), "OtraClave2026", "Server=db;User Id=app;Password=Secreta#99"));
    }
}
