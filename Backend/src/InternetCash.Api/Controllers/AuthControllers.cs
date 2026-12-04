using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/auth")]
[Produces("application/json")]
public class AuthController : ControllerBase
{
    private readonly AuthAppService _auth;
    private readonly ICurrentUser _current;

    public AuthController(AuthAppService auth, ICurrentUser current)
    {
        _auth = auth;
        _current = current;
    }

    /// <summary>Inicia sesión con usuario (o correo) y contraseña. 3 intentos fallidos bloquean el usuario.</summary>
    [HttpPost("login")]
    [AllowAnonymous]
    public Task<LoginResponse> Login(LoginRequest request, CancellationToken ct) =>
        _auth.LoginAsync(request, HttpContext.Connection.RemoteIpAddress?.ToString(), ct);

    [HttpPost("logout")]
    [Authorize]
    public async Task<MessageResponse> Logout(CancellationToken ct)
    {
        await _auth.LogoutAsync(_current.UserId, _current.SessionId, ct);
        return new MessageResponse("Sesión cerrada correctamente.");
    }

    [HttpGet("me")]
    [Authorize]
    public Task<UserDto> Me(CancellationToken ct) => _auth.MeAsync(_current.UserId, ct);

    /// <summary>Envía un correo con el enlace de recuperación de contraseña.</summary>
    [HttpPost("forgot-password")]
    [AllowAnonymous]
    public async Task<MessageResponse> ForgotPassword(ForgotPasswordRequest request, CancellationToken ct)
    {
        await _auth.ForgotPasswordAsync(request, ct);
        return new MessageResponse("Si el correo está registrado, recibirá un enlace para restablecer su contraseña.");
    }

    [HttpPost("reset-password")]
    [AllowAnonymous]
    public async Task<MessageResponse> ResetPassword(ResetPasswordRequest request, CancellationToken ct)
    {
        await _auth.ResetPasswordAsync(request, ct);
        return new MessageResponse("Contraseña actualizada correctamente. Ya puede iniciar sesión.");
    }
}

[ApiController]
[Route("api/menu")]
[Authorize]
public class MenuController : ControllerBase
{
    private readonly MenuAppService _menu;
    private readonly ICurrentUser _current;

    public MenuController(MenuAppService menu, ICurrentUser current)
    {
        _menu = menu;
        _current = current;
    }

    /// <summary>Menú del usuario autenticado, cargado desde la base de datos según su rol.</summary>
    [HttpGet]
    public Task<IReadOnlyList<MenuItemDto>> Get(CancellationToken ct) => _menu.ForRoleAsync(_current.Role, ct);
}

[ApiController]
[Route("api/home")]
[Authorize]
public class HomeController : ControllerBase
{
    private readonly HomeAppService _home;

    public HomeController(HomeAppService home) => _home = home;

    [HttpGet("summary")]
    public Task<HomeSummaryDto> Summary(CancellationToken ct) => _home.SummaryAsync(ct);
}

[ApiController]
[Route("api/dashboard")]
[Authorize(Roles = Roles.Admin)]
public class DashboardController : ControllerBase
{
    private readonly DashboardAppService _dashboard;

    public DashboardController(DashboardAppService dashboard) => _dashboard = dashboard;

    [HttpGet("users")]
    public Task<UserIndicatorsDto> Users(CancellationToken ct) => _dashboard.UsersAsync(ct);

    [HttpGet("operations")]
    public Task<OperationIndicatorsDto> Operations([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken ct) =>
        _dashboard.OperationsAsync(from, to, ct);
}
