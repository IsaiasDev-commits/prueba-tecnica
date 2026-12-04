using InternetCash.Application.Abstractions;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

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

/// <summary>Aplica migraciones (incluye stored procedures) y crea el administrador inicial.</summary>
public class DbInitializer
{
    private readonly AppDbContext _db;
    private readonly IPasswordHasher _hasher;
    private readonly SeedOptions _seed;
    private readonly ILogger<DbInitializer> _logger;

    public DbInitializer(AppDbContext db, IPasswordHasher hasher, IOptions<SeedOptions> seed, ILogger<DbInitializer> logger)
    {
        _db = db;
        _hasher = hasher;
        _seed = seed.Value;
        _logger = logger;
    }

    public async Task InitializeAsync(CancellationToken ct = default)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await _db.Database.MigrateAsync(ct);
                break;
            }
            catch (Exception ex) when (attempt < 20 && ex is not OperationCanceledException)
            {
                _logger.LogWarning("Base de datos no disponible (intento {Attempt}): {Message}", attempt, ex.Message);
                await Task.Delay(TimeSpan.FromSeconds(5), ct);
            }
        }

        if (!await _db.Users.IgnoreQueryFilters().AnyAsync(u => u.RolId == Roles.AdminId, ct))
        {
            var error = UserRules.ValidateUsername(_seed.AdminUsername) ?? UserRules.ValidatePassword(_seed.AdminPassword);
            if (error is not null)
                throw new InvalidOperationException($"Configuración Seed del administrador inválida: {error}");

            _db.Users.Add(new User
            {
                Username = _seed.AdminUsername,
                FullName = _seed.AdminFullName,
                Email = _seed.AdminEmail,
                Password = _hasher.Hash(_seed.AdminPassword),
                RolId = Roles.AdminId,
                StatusId = UserStatuses.Active,
                CreationDate = DateTime.UtcNow,
                DateApproval = DateTime.UtcNow
            });
            await _db.SaveChangesAsync(ct);
            _logger.LogInformation("Administrador inicial '{Username}' creado.", _seed.AdminUsername);
        }

        if (_seed.InitialCatalog && !await _db.Services.IgnoreQueryFilters().AnyAsync(ct))
        {
            _db.Services.AddRange(
                NewService("Plan Hogar 100", "Fibra óptica residencial simétrica", 100, 20.00m, "Router WiFi 5", "ONT GPON"),
                NewService("Plan Hogar 300", "Fibra óptica residencial con WiFi 6", 300, 30.00m, "Router WiFi 6", "ONT GPON"),
                NewService("Plan Pro 600", "Fibra óptica para teletrabajo y gaming", 600, 45.00m, "Router WiFi 6", "ONT GPON", "Repetidor Mesh"),
                NewService("Plan Empresa 1000", "Fibra óptica empresarial con IP fija", 1000, 80.00m, "Router empresarial", "ONT GPON", "Switch 8 puertos"));
            _db.Cashes.AddRange(
                new Cash { CashDescription = "Caja 1", Active = true },
                new Cash { CashDescription = "Caja 2", Active = true },
                new Cash { CashDescription = "Caja 3", Active = true });
            await _db.SaveChangesAsync(ct);
            _logger.LogInformation("Catálogo inicial de servicios y cajas creado.");
        }
    }

    private static Service NewService(string name, string description, int speed, decimal price, params string[] devices)
    {
        var service = new Service { ServiceName = name, ServiceDescription = description, SpeedMbps = speed, Price = price, Active = true };
        foreach (var d in devices) service.Devices.Add(new Device { DeviceName = d });
        return service;
    }
}
