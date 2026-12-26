using System.Text.RegularExpressions;
using InternetCash.Application.Dtos.Auth;
using InternetCash.Application.Services;
using InternetCash.Domain;
using InternetCash.Domain.Exceptions;
using InternetCash.Infrastructure.Services.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InternetCash.Tests;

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
        Assert.False(string.IsNullOrEmpty(response.Response.Token));
        Assert.False(string.IsNullOrEmpty(response.RefreshToken));
        Assert.Equal(Roles.Cashier, response.Response.User.RolName);
        Assert.Equal(1, await t.Db.UserSessions.CountAsync(s => s.Active));
    }

    [Fact]
    public async Task Three_failed_attempts_block_user()
    {
        using var t = new TestContext();
        var auth = Service(t);
        await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2025", "Mala1234"), null));
        await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2025", "Mala1234"), null));
        // El tercer fallo bloquea la cuenta y lo informa: «Cuenta bloqueada. Por favor, contacte con el administrador.»
        var third = await Assert.ThrowsAsync<ForbiddenException>(() => auth.LoginAsync(new LoginRequest("cajero2025", "Mala1234"), null));
        Assert.Contains("Cuenta bloqueada", third.Message);
        Assert.Contains("contacte con el administrador", third.Message);
        var user = await t.Db.Users.AsNoTracking().FirstAsync(u => u.UserId == t.Cashier.UserId);
        Assert.Equal(UserStatuses.Blocked, user.StatusId);
        // Ni siquiera la contraseña correcta permite entrar, y el aviso es el mismo (no revela si la contraseña es correcta).
        var correct = await Assert.ThrowsAsync<ForbiddenException>(() => auth.LoginAsync(new LoginRequest("cajero2025", TestContext.Password), null));
        Assert.Equal(third.Message, correct.Message);
        Assert.Equal(3, (await t.Db.Users.AsNoTracking().FirstAsync(u => u.UserId == t.Cashier.UserId)).FailedAttempts);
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
        var pending = await t.Db.Users.FirstAsync(u => u.UserId == t.Cashier2.UserId);
        pending.StatusId = UserStatuses.Pending;
        await t.Db.SaveChangesAsync();

        // Inexistente, contraseña incorrecta y cuenta pendiente con contraseña incorrecta: misma respuesta.
        var missing = await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("noexiste2025", "Mala1234"), null));
        var wrong = await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2025", "Mala1234"), null));
        var wrongPending = await Assert.ThrowsAsync<UnauthorizedException>(() => auth.LoginAsync(new LoginRequest("cajero2026", "Mala1234"), null));
        Assert.Equal(missing.Message, wrong.Message);
        Assert.Equal(missing.Message, wrongPending.Message);
    }

    [Fact]
    public async Task Blocked_account_is_reported_with_a_contact_the_administrator_message()
    {
        using var t = new TestContext();
        var auth = Service(t);
        var blocked = await t.Db.Users.FirstAsync(u => u.UserId == t.Cashier2.UserId);
        blocked.StatusId = UserStatuses.Blocked;
        await t.Db.SaveChangesAsync();

        var wrong = await Assert.ThrowsAsync<ForbiddenException>(() => auth.LoginAsync(new LoginRequest("cajero2026", "Mala1234"), null));
        var correct = await Assert.ThrowsAsync<ForbiddenException>(() => auth.LoginAsync(new LoginRequest("cajero2026", TestContext.Password), null));
        Assert.Equal("Cuenta bloqueada. Por favor, contacte con el administrador.", wrong.Message);
        Assert.Equal(wrong.Message, correct.Message);
    }

    [Fact]
    public async Task Password_recovery_sends_email_and_resets_password()
    {
        using var t = new TestContext();
        var auth = Service(t);
        await auth.ForgotPasswordAsync(new ForgotPasswordRequest(t.Cashier.Email));
        var mail = Assert.Single(t.Email.Sent);
        // En el fragmento: el navegador no lo envía al servidor y no queda en los logs de acceso.
        Assert.Contains("/auth/reset-password#token=", mail.Body);
        var token = Regex.Match(mail.Body, "token=([0-9a-f]+)").Groups[1].Value;

        await auth.ResetPasswordAsync(new ResetPasswordRequest(token, "NuevaClave9"));
        var response = await auth.LoginAsync(new LoginRequest("cajero2025", "NuevaClave9"), null);
        Assert.NotNull(response.Response.Token);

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
