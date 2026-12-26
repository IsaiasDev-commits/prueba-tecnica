using InternetCash.Application.Abstractions;
using InternetCash.Application.Services;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Infrastructure.Persistence;
using InternetCash.Infrastructure.Services.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Options;

namespace InternetCash.Tests;

public sealed class TestContext : IDisposable
{
    public AppDbContext Db { get; }
    private readonly DbContextOptions<AppDbContext> _options;
    /// <summary>Otro contexto sobre la misma base en memoria (simula una petición concurrente).</summary>
    public AppDbContext NewDbContext() => new(_options);
    public SessionTerminator Sessions => new(Db, Clock, Sp);
    public CashOperationGuard Guard => new(Db, Current, Clock, Sp);
    public TestCurrentUser Current { get; } = new();
    public TestClock Clock { get; } = new();
    public CapturingEmailSender Email { get; } = new();
    public BCryptPasswordHasher Hasher { get; } = new();
    public InMemoryStoredProcedures Sp { get; }
    public IOptions<AppOptions> AppOptions { get; } = Options.Create(new AppOptions());

    public User Admin { get; }
    public User Manager { get; }
    public User Cashier { get; }
    public User Cashier2 { get; }

    public TestContext()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .ConfigureWarnings(w => w.Ignore(InMemoryEventId.TransactionIgnoredWarning))
            .Options;
        _options = options;
        Db = new AppDbContext(options);
        Db.Database.EnsureCreated(); // aplica HasData (roles, estados, catálogos, menú)
        Sp = new InMemoryStoredProcedures(Db);

        Admin = AddUser("admin2025", Roles.AdminId);
        Manager = AddUser("gestor2025", Roles.ManagerId);
        Cashier = AddUser("cajero2025", Roles.CashierId);
        Cashier2 = AddUser("cajero2026", Roles.CashierId);
        Db.SaveChanges();
        Db.ChangeTracker.Clear();
        Act(Admin, Roles.Admin);
    }

    public const string Password = "Clave2025X";

    public TestContext Act(User user, string role)
    {
        Current.UserId = user.UserId;
        Current.Role = role;
        return this;
    }

    private User AddUser(string username, int rolId)
    {
        var user = new User
        {
            Username = username,
            FullName = username,
            Email = $"{username}@test.local",
            Password = Hasher.Hash(Password),
            RolId = rolId,
            StatusId = UserStatuses.Active,
            CreationDate = Clock.UtcNow
        };
        Db.Users.Add(user);
        return user;
    }

    public void Dispose() => Db.Dispose();
}
