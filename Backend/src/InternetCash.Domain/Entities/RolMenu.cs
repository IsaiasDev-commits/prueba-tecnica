namespace InternetCash.Domain.Entities;

public class RolMenu
{
    public int RolId { get; set; }
    public Rol? Rol { get; set; }
    public int MenuId { get; set; }
    public Menu? Menu { get; set; }
}
