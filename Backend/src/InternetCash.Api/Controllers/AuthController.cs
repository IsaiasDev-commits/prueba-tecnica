using InternetCash.Api.Infrastructure;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Auth;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Dtos.Users;
using InternetCash.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/auth")]
[Produces("application/json")]
public class AuthController : ControllerBase
{
    private readonly AuthAppService _auth;
    private readonly ICurrentUser _current;
    private readonly bool _secureCookie;
    private readonly IReadOnlyCollection<string> _allowedOrigins;

    public AuthController(AuthAppService auth, ICurrentUser current, IOptions<RefreshCookieOptions> cookie, AllowedOrigins origins)
    {
        _auth = auth;
        _current = current;
        _secureCookie = cookie.Value.Secure;
        _allowedOrigins = origins.Values;
    }

    /// <summary>
    /// Inicia sesión con usuario (o correo) y contraseña. 3 intentos fallidos bloquean el usuario. Devuelve un token
    /// de acceso corto y deja el de refresco en una cookie HttpOnly.
    /// </summary>
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.Login)]
    public async Task<LoginResponse> Login(LoginRequest request, CancellationToken ct) =>
        WithCookie(await _auth.LoginAsync(request, HttpContext.Connection.RemoteIpAddress?.ToString(), ct));

    /// <summary>Renueva el token de acceso con la cookie de refresco, que se rota en cada uso.</summary>
    [HttpPost("refresh")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.Refresh)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<LoginResponse>> Refresh(CancellationToken ct)
    {
        if (!RefreshCookie.IsAllowedOrigin(Request, _allowedOrigins))
            return ProblemJson(StatusCodes.Status403Forbidden, "Origen no permitido.");
        try
        {
            return WithCookie(await _auth.RefreshAsync(RefreshCookie.Read(Request), ct));
        }
        catch (Domain.Exceptions.UnauthorizedException ex)
        {
            // Se responde aquí y no en el manejador global, que limpia las cabeceras: la cookie inútil se borra.
            RefreshCookie.Delete(Response, _secureCookie);
            return ProblemJson(StatusCodes.Status401Unauthorized, ex.Message);
        }
    }

    [HttpPost("logout")]
    [Authorize]
    public async Task<MessageResponse> Logout(CancellationToken ct)
    {
        await _auth.LogoutAsync(_current.UserId, _current.SessionId, ct);
        RefreshCookie.Delete(Response, _secureCookie);
        return new MessageResponse("Sesión cerrada correctamente.");
    }

    /// <summary>Problem Details con su tipo de contenido (el [Produces] del controlador lo cambiaría en un ObjectResult).</summary>
    private JsonResult ProblemJson(int status, string detail) =>
        new(ProblemDetailsFactory.CreateProblemDetails(HttpContext, status, detail: detail))
        {
            StatusCode = status,
            ContentType = "application/problem+json",
        };

    private LoginResponse WithCookie(AuthResult result)
    {
        RefreshCookie.Write(Response, result.RefreshToken, result.RefreshExpiresAt, _secureCookie);
        return result.Response;
    }

    [HttpGet("me")]
    [Authorize]
    public Task<UserDto> Me(CancellationToken ct) => _auth.MeAsync(_current.UserId, ct);

    /// <summary>Encola el envío del enlace de recuperación; responde igual exista o no el correo.</summary>
    [HttpPost("forgot-password")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.PasswordRecovery)]
    public MessageResponse ForgotPassword(ForgotPasswordRequest request, [FromServices] PasswordResetRequestService resets)
    {
        resets.Request(request);
        return new MessageResponse("Si el correo está registrado, recibirá un enlace para restablecer su contraseña.");
    }

    [HttpPost("reset-password")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.PasswordRecovery)]
    public async Task<MessageResponse> ResetPassword(ResetPasswordRequest request, CancellationToken ct)
    {
        await _auth.ResetPasswordAsync(request, ct);
        return new MessageResponse("Contraseña actualizada correctamente. Ya puede iniciar sesión.");
    }
}
