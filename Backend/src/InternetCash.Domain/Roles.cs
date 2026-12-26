namespace InternetCash.Domain;

/// <summary>
/// Roles del sistema. Invariante: los ids coinciden con las filas sembradas en la tabla de roles (HasData de
/// RolConfiguration); la prueba <c>SeedInvariantTests</c> falla si divergen.
/// </summary>
public static class Roles
{
    public const int AdminId = 1;
    public const int ManagerId = 2;
    public const int CashierId = 3;

    public const string Admin = "ADMINISTRADOR";
    public const string Manager = "GESTOR";
    public const string Cashier = "CAJERO";

    public const string AdminOrManager = Admin + "," + Manager;
    public const string CashierOrAdmin = Cashier + "," + Admin;
}
