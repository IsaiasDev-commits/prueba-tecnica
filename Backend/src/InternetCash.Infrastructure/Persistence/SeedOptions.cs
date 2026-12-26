namespace InternetCash.Infrastructure.Persistence;

public class SeedOptions
{
    public const string Section = "Seed";
    public string AdminUsername { get; set; } = "admin2025";
    public string AdminEmail { get; set; } = "admin@internetcash.local";
    public string AdminFullName { get; set; } = "Administrador del sistema";
    /// <summary>Contraseña inicial del administrador. Debe configurarse por variable de entorno.</summary>
    public string AdminPassword { get; set; } = string.Empty;
    /// <summary>Crea servicios y cajas iniciales para poder operar desde el primer arranque.</summary>
    public bool InitialCatalog { get; set; } = true;
}
