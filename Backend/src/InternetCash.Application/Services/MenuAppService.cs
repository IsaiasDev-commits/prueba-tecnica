using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Menu;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

public class MenuAppService
{
    private readonly IAppDbContext _db;

    public MenuAppService(IAppDbContext db) => _db = db;

    /// <summary>Menú del rol obtenido desde la base de datos.</summary>
    public async Task<IReadOnlyList<MenuItemDto>> ForRoleAsync(string roleName, CancellationToken ct = default) =>
        await _db.RolMenus.AsNoTracking()
            .Where(rm => rm.Rol!.RolName == roleName && rm.Menu!.Active)
            .OrderBy(rm => rm.Menu!.MenuOrder)
            .Select(rm => new MenuItemDto(rm.MenuId, rm.Menu!.Title, rm.Menu.Route, rm.Menu.Icon, rm.Menu.MenuOrder))
            .ToListAsync(ct);
}
