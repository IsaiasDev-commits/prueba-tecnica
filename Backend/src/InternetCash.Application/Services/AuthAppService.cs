using System.Net;
using System.Security.Cryptography;
using System.Text;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InternetCash.Application.Services;

public class AuthAppService
{
    private readonly IAppDbContext _db;
    private readonly IPasswordHasher _hasher;
    private readonly ITokenService _tokens;
    private readonly IEmailSender _email;
    private readonly IClock _clock;
    private readonly AppOptions _options;
    private readonly SessionTerminator _sessions;

    public AuthAppService(IAppDbContext db, IPasswordHasher hasher, ITokenService tokens,
        IEmailSender email, IClock clock, IOptions<AppOptions> options, SessionTerminator sessions)
    {
        _sessions = sessions;
        _db = db;
        _hasher = hasher;
        _tokens = tokens;
        _email = email;
        _clock = clock;
        _options = options.Value;
    }

    public async Task<LoginResponse> LoginAsync(LoginRequest request, string? ipAddress, CancellationToken ct = default)
    {
        var errors = new RuleErrors();
        if (string.IsNullOrWhiteSpace(request.Username)) errors.Add("username", "El usuario es obligatorio.");
        if (string.IsNullOrEmpty(request.Password)) errors.Add("password", "La contraseña es obligatoria.");
        errors.ThrowIfAny();

        var login = request.Username.Trim();
        var userId = await _db.Users.Where(u => u.Username == login || u.Email == login)
            .Select(u => (int?)u.UserId).FirstOrDefaultAsync(ct);

        // Sin enumeración de usuarios: mientras no se demuestre conocer la contraseña, la respuesta (código, mensaje y
        // tiempo) es idéntica para un usuario inexistente, eliminado, bloqueado, pendiente, inactivo o con contraseña
        // incorrecta. El estado de la cuenta solo se revela a quien envía la contraseña correcta.
        if (userId is null)
        {
            _hasher.Verify(request.Password, DummyHash()); // mismo coste BCrypt que un usuario existente
            throw new UnauthorizedException(InvalidCredentials);
        }

        // Los inicios de sesión de un mismo usuario se serializan (bloqueo de su fila hasta el commit):
        // intentos fallidos simultáneos no pueden evadir el bloqueo por 3 intentos (contador sin pérdidas)
        // y logins correctos simultáneos dejan una sola sesión activa.
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        await _sessions.LockUserAsync(userId.Value, ct);
        var user = await _db.Users.Include(u => u.Rol).FirstOrDefaultAsync(u => u.UserId == userId, ct)
                   ?? throw new UnauthorizedException(InvalidCredentials);

        var now = _clock.UtcNow;
        var passwordOk = _hasher.Verify(request.Password, user.Password);
        // Una cuenta bloqueada (o con los intentos agotados) responde siempre igual, acierte o no la contraseña:
        // así no sirve como oráculo para seguir probando contraseñas. Se desbloquea con la recuperación de contraseña.
        var locked = user.StatusId == UserStatuses.Blocked || user.FailedAttempts >= SecurityPolicy.MaxFailedAttempts;
        if (!passwordOk || locked)
        {
            if (!passwordOk && !locked)
            {
                // Todo fallo cuenta (también en cuentas pendientes o inactivas); al tercero la cuenta activa se bloquea.
                user.FailedAttempts++;
                if (user.StatusId == UserStatuses.Active && user.FailedAttempts >= SecurityPolicy.MaxFailedAttempts)
                    user.StatusId = UserStatuses.Blocked;
                await _db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
            }
            throw new UnauthorizedException(InvalidCredentials);
        }

        // Contraseña correcta: solo ahora se informa por qué la cuenta no puede entrar.
        switch (user.StatusId)
        {
            case UserStatuses.Pending:
                throw new ForbiddenException("El usuario está pendiente de aprobación por un administrador.");
            case UserStatuses.Inactive:
                throw new ForbiddenException("El usuario está inactivo.");
        }

        // Una sola sesión por usuario: se cierran las anteriores, sus cajas y sus turnos en atención vuelven a la cola.
        await _sessions.CloseUserSessionsAsync(user.UserId, ct);

        var session = new UserSession
        {
            SessionId = Guid.NewGuid(),
            UserId = user.UserId,
            StartDate = now,
            LastActivity = now,
            Active = true,
            IpAddress = ipAddress
        };
        _db.UserSessions.Add(session);
        user.FailedAttempts = 0;
        user.LastLogin = now;
        await _db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        var token = _tokens.CreateToken(user, user.Rol!.RolName, session.SessionId);
        var dto = await _db.Users.Where(u => u.UserId == user.UserId).ToDto(_db).FirstAsync(ct);
        return new LoginResponse(token.Token, token.ExpiresAt, dto);
    }

    public async Task LogoutAsync(int userId, Guid sessionId, CancellationToken ct = default)
    {
        var now = _clock.UtcNow;
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        var session = await _db.UserSessions.FirstOrDefaultAsync(s => s.SessionId == sessionId && s.UserId == userId, ct);
        if (session is { Active: true })
        {
            session.Active = false;
            session.EndDate = now;
        }
        await _db.SaveChangesAsync(ct);
        // Libera la caja (espera a que termine cualquier operación de caja en curso) y devuelve a PEN los turnos EAT.
        await _sessions.ReleaseCashAsync(userId, ct);
        await tx.CommitAsync(ct);
    }

    public async Task<UserDto> MeAsync(int userId, CancellationToken ct = default) =>
        await _db.Users.Where(u => u.UserId == userId).ToDto(_db).FirstOrDefaultAsync(ct)
        ?? throw new NotFoundException("Usuario no encontrado.");

    /// <summary>Valida que la sesión del token siga activa y registra actividad.</summary>
    public async Task<bool> ValidateSessionAsync(Guid sessionId, int userId, CancellationToken ct = default)
    {
        var session = await _db.UserSessions
            .Where(s => s.SessionId == sessionId && s.UserId == userId && s.Active)
            .Select(s => new { s.SessionId, s.LastActivity, s.User!.StatusId, s.User.IsDeleted })
            .FirstOrDefaultAsync(ct);
        if (session is null || session.IsDeleted || session.StatusId != UserStatuses.Active) return false;

        var now = _clock.UtcNow;
        if (now - session.LastActivity > TimeSpan.FromMinutes(1))
        {
            await _db.UserSessions.Where(s => s.SessionId == sessionId)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.LastActivity, now), ct);
        }
        return true;
    }

    public async Task ForgotPasswordAsync(ForgotPasswordRequest request, CancellationToken ct = default)
    {
        new RuleErrors().Also(e => e.AddIf("email", CommonRules.ValidateEmail(request.Email))).ThrowIfAny();

        var email = request.Email.Trim();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
        // No se revela si el correo existe (evita enumeración de usuarios).
        if (user is null || user.StatusId is UserStatuses.Pending or UserStatuses.Inactive) return;

        var rawToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        var now = _clock.UtcNow;

        // Invalida tokens anteriores no usados
        var previous = await _db.PasswordResets.Where(p => p.UserId == user.UserId && p.UsedAt == null).ToListAsync(ct);
        foreach (var p in previous) p.UsedAt = now;

        _db.PasswordResets.Add(new PasswordReset
        {
            UserId = user.UserId,
            TokenHash = HashToken(rawToken),
            CreatedAt = now,
            ExpiresAt = now.AddMinutes(_options.PasswordResetMinutes)
        });
        await _db.SaveChangesAsync(ct);

        var link = $"{_options.FrontendUrl.TrimEnd('/')}/auth/reset-password?token={rawToken}";
        var body = $"""
            <p>Hola <strong>{WebUtility.HtmlEncode(user.FullName)}</strong>,</p>
            <p>Recibimos una solicitud para restablecer la contraseña del usuario <strong>{WebUtility.HtmlEncode(user.Username)}</strong>.</p>
            <p><a href="{link}">Haga clic aquí para crear una nueva contraseña</a>. El enlace expira en {_options.PasswordResetMinutes} minutos.</p>
            <p>Si usted no realizó esta solicitud, ignore este mensaje.</p>
            """;
        await _email.SendAsync(user.Email, "Recuperación de contraseña", body, ct);
    }

    public async Task ResetPasswordAsync(ResetPasswordRequest request, CancellationToken ct = default)
    {
        var errors = new RuleErrors();
        if (string.IsNullOrWhiteSpace(request.Token)) errors.Add("token", "El token es obligatorio.");
        errors.AddIf("newPassword", UserRules.ValidatePassword(request.NewPassword));
        errors.ThrowIfAny();

        var now = _clock.UtcNow;
        var hash = HashToken(request.Token.Trim());
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        var reset = await _db.PasswordResets.Include(p => p.User)
            .FirstOrDefaultAsync(p => p.TokenHash == hash, ct);

        if (reset is null || reset.UsedAt is not null || reset.ExpiresAt < now || reset.User is null)
            throw new BusinessRuleException(InvalidResetToken);

        // 1) Consumo atómico del token: UsedAt es token de concurrencia (UPDATE ... WHERE usedat IS NULL).
        //    Si otra petición lo consumió en paralelo no se actualiza ninguna fila y se aborta sin cambiar la contraseña.
        reset.UsedAt = now;
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new BusinessRuleException(InvalidResetToken);
        }

        // 2) Solo quien consumió el token aplica la nueva contraseña (misma transacción).
        var user = reset.User;
        user.Password = _hasher.Hash(request.NewPassword);
        user.FailedAttempts = 0;
        if (user.StatusId == UserStatuses.Blocked) user.StatusId = UserStatuses.Active;
        await _db.SaveChangesAsync(ct);
        await _sessions.CloseUserSessionsAsync(user.UserId, ct);
        await tx.CommitAsync(ct);
    }

    private const string InvalidCredentials =
        "Usuario o contraseña incorrectos. Tras 3 intentos fallidos la cuenta se bloquea; " +
        "si no recuerda su contraseña, use «¿Olvidó su contraseña?».";

    private static string? _dummyHash;

    /// <summary>Hash BCrypt de una contraseña aleatoria, para igualar el tiempo de respuesta de usuarios inexistentes.</summary>
    private string DummyHash() => _dummyHash ??= _hasher.Hash(Guid.NewGuid().ToString("N"));

    private const string InvalidResetToken ="El enlace de recuperación es inválido o ha expirado.";

    internal static string HashToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}

internal static class RuleErrorsExtensions
{
    public static RuleErrors Also(this RuleErrors errors, Action<RuleErrors> action)
    {
        action(errors);
        return errors;
    }
}
