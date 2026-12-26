using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Auth;
using InternetCash.Application.Dtos.Users;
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

    public async Task<AuthResult> LoginAsync(LoginRequest request, string? ipAddress, CancellationToken ct = default)
    {
        var errors = new RuleErrors();
        if (string.IsNullOrWhiteSpace(request.Username)) errors.Add("username", "El usuario es obligatorio.");
        if (string.IsNullOrEmpty(request.Password)) errors.Add("password", "La contraseña es obligatoria.");
        errors.ThrowIfAny();

        var login = request.Username.Trim();
        var userId = await _db.Users.Where(u => u.Username == login || u.Email == login)
            .Select(u => (int?)u.UserId).FirstOrDefaultAsync(ct);

        // Sin enumeración de usuarios: mientras no se demuestre conocer la contraseña, la respuesta (código, mensaje y
        // tiempo) es idéntica para un usuario inexistente, eliminado, pendiente, inactivo o con contraseña incorrecta.
        // Excepción decidida por negocio: una cuenta BLOQUEADA se informa como tal (403) para que el usuario sepa que
        // debe contactar al administrador.
        if (userId is null)
        {
            _hasher.Verify(request.Password, DummyHash()); // mismo coste BCrypt que un usuario existente
            throw new UnauthorizedException(InvalidCredentials);
        }

        // Los inicios de sesión de un mismo usuario se serializan (bloqueo de su fila hasta el commit):
        // intentos fallidos simultáneos no pueden evadir el bloqueo por 3 intentos (contador sin pérdidas)
        // y logins correctos simultáneos dejan una sola sesión activa.
        await using var tx = await _db.BeginTransactionAsync(ct);
        await _sessions.LockUserAsync(userId.Value, ct);
        var user = await _db.Users.Include(u => u.Rol).FirstOrDefaultAsync(u => u.UserId == userId, ct)
                   ?? throw new UnauthorizedException(InvalidCredentials);

        var now = _clock.UtcNow;
        var passwordOk = _hasher.Verify(request.Password, user.Password);
        // Cuenta bloqueada: siempre el mismo aviso (acierte o no la contraseña), así no sirve como oráculo para seguir
        // probando contraseñas. Se desbloquea por el administrador o con la recuperación de contraseña.
        if (user.IsBlocked) throw new ForbiddenException(BlockedAccount);

        var locked = user.HasExhaustedAttempts; // pendiente/inactiva con intentos agotados
        if (!passwordOk || locked)
        {
            if (!passwordOk && !locked)
            {
                // Todo fallo cuenta (también en cuentas pendientes o inactivas); al tercero la cuenta activa se bloquea.
                var blocked = user.RegisterFailedLogin();
                _db.AuditLogs.Add(AuditLog.Event(blocked ? AuditActions.AccountBlocked : AuditActions.LoginFailed,
                    nameof(User), user.UserId, JsonSerializer.Serialize(new { user.FailedAttempts })));
                await _db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
                if (blocked) throw new ForbiddenException(BlockedAccount);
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
        var refreshExpiresAt = now.AddHours(SecurityPolicy.SessionMaxHours);
        var refreshToken = IssueRefreshToken(session.SessionId, now, refreshExpiresAt);
        user.RegisterSuccessfulLogin(now);
        _db.AuditLogs.Add(AuditLog.Event(AuditActions.LoginSucceeded, nameof(UserSession), session.SessionId, actorId: user.UserId));
        await _db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return await ResultAsync(user, session.SessionId, refreshToken, refreshExpiresAt, ct);
    }

    /// <summary>
    /// Renueva el token de acceso con el token de refresco y lo rota. Presentar uno ya consumido indica que fue
    /// copiado: se cierra la sesión (las dos copias dejan de servir) y queda en la auditoría.
    /// </summary>
    public async Task<AuthResult> RefreshAsync(string? rawToken, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(rawToken)) throw new UnauthorizedException(SessionEnded);
        var now = _clock.UtcNow;
        var hash = HashToken(rawToken.Trim());
        var stored = await _db.RefreshTokens
            .Include(r => r.Session).ThenInclude(s => s!.User).ThenInclude(u => u!.Rol)
            .FirstOrDefaultAsync(r => r.TokenHash == hash, ct);
        var session = stored?.Session;
        var user = session?.User;
        if (stored is null || session is null || user is null) throw new UnauthorizedException(SessionEnded);

        if (stored.UsedAt is not null)
        {
            if (session.Active)
            {
                await using var tx = await _db.BeginTransactionAsync(ct);
                _db.AuditLogs.Add(AuditLog.Event(AuditActions.RefreshTokenReused, nameof(UserSession), session.SessionId, actorId: user.UserId));
                await _sessions.CloseUserSessionsAsync(user.UserId, ct);
                await tx.CommitAsync(ct);
            }
            throw new UnauthorizedException(SessionEnded);
        }
        if (stored.ExpiresAt <= now || !session.Active || user.IsDeleted || user.StatusId != UserStatuses.Active)
            throw new UnauthorizedException(SessionEnded);

        stored.UsedAt = now;
        session.LastActivity = now;
        var next = IssueRefreshToken(session.SessionId, now, stored.ExpiresAt);
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            // Otra petición consumió este mismo token a la vez: solo una de las dos obtiene el siguiente.
            throw new UnauthorizedException(SessionEnded);
        }
        return await ResultAsync(user, session.SessionId, next, stored.ExpiresAt, ct);
    }

    private string IssueRefreshToken(Guid sessionId, DateTime now, DateTime expiresAt)
    {
        var raw = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        _db.RefreshTokens.Add(new RefreshToken
        {
            RefreshTokenId = Guid.NewGuid(),
            SessionId = sessionId,
            TokenHash = HashToken(raw),
            CreatedAt = now,
            ExpiresAt = expiresAt,
        });
        return raw;
    }

    private async Task<AuthResult> ResultAsync(User user, Guid sessionId, string refreshToken, DateTime refreshExpiresAt, CancellationToken ct)
    {
        var token = _tokens.CreateToken(user, user.Rol!.RolName, sessionId);
        var dto = await _db.Users.Where(u => u.UserId == user.UserId).ToDto(_db).FirstAsync(ct);
        return new AuthResult(new LoginResponse(token.Token, token.ExpiresAt, dto), refreshToken, refreshExpiresAt);
    }

    public async Task LogoutAsync(int userId, Guid sessionId, CancellationToken ct = default)
    {
        var now = _clock.UtcNow;
        await using var tx = await _db.BeginTransactionAsync(ct);
        var session = await _db.UserSessions.FirstOrDefaultAsync(s => s.SessionId == sessionId && s.UserId == userId, ct);
        if (session is { Active: true })
        {
            session.Active = false;
            session.EndDate = now;
            _db.AuditLogs.Add(AuditLog.Event(AuditActions.Logout, nameof(UserSession), sessionId, actorId: userId));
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
        if (now - session.LastActivity > TimeSpan.FromMinutes(SecurityPolicy.SessionActivityWriteIntervalMinutes))
        {
            await _db.UserSessions.Where(s => s.SessionId == sessionId)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.LastActivity, now), ct);
        }
        return true;
    }

    public async Task ForgotPasswordAsync(ForgotPasswordRequest request, CancellationToken ct = default)
    {
        var errors = new RuleErrors();
        errors.AddIf("email", CommonRules.ValidateEmail(request.Email));
        errors.ThrowIfAny();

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

        var link = $"{_options.FrontendUrl.TrimEnd('/')}/auth/reset-password#token={rawToken}";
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
        await using var tx = await _db.BeginTransactionAsync(ct);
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
        user.ResetPassword(_hasher.Hash(request.NewPassword));
        _db.AuditLogs.Add(AuditLog.Event(AuditActions.PasswordReset, nameof(User), user.UserId, actorId: user.UserId));
        await _db.SaveChangesAsync(ct);
        await _sessions.CloseUserSessionsAsync(user.UserId, ct);
        await tx.CommitAsync(ct);
    }

    private const string InvalidCredentials =
        "Usuario o contraseña incorrectos. Tras 3 intentos fallidos la cuenta se bloquea; " +
        "si no recuerda su contraseña, use «¿Olvidó su contraseña?».";

    private const string SessionEnded = "La sesión ha finalizado. Ingrese nuevamente.";

    private const string BlockedAccount = "Cuenta bloqueada. Por favor, contacte con el administrador.";

    private static string? _dummyHash;

    /// <summary>Hash BCrypt de una contraseña aleatoria, para igualar el tiempo de respuesta de usuarios inexistentes.</summary>
    private string DummyHash() => _dummyHash ??= _hasher.Hash(Guid.NewGuid().ToString("N"));

    private const string InvalidResetToken = "El enlace de recuperación es inválido o ha expirado.";

    internal static string HashToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}
