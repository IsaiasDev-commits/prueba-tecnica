namespace InternetCash.Domain.Entities;

public class Rol
{
    public int RolId { get; set; }
    public string RolName { get; set; } = string.Empty;
    public ICollection<User> Users { get; set; } = new List<User>();
    public ICollection<RolMenu> RolMenus { get; set; } = new List<RolMenu>();
}
