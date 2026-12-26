using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Menu;
using InternetCash.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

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
