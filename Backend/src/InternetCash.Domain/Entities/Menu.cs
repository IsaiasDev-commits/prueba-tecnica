namespace InternetCash.Domain.Entities;

public class Menu
{
    public int MenuId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Route { get; set; } = string.Empty;
    public string Icon { get; set; } = string.Empty;
    public int MenuOrder { get; set; }
    public bool Active { get; set; } = true;
    public ICollection<RolMenu> RolMenus { get; set; } = new List<RolMenu>();
}
