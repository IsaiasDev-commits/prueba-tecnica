using InternetCash.Application.Abstractions;
using InternetCash.Application.Services;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Infrastructure.Persistence;
using InternetCash.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Options;

namespace InternetCash.Tests;

public class TestCurrentUser : ICurrentUser
{
    public int UserId { get; set; }
    public string Role { get; set; } = Roles.Admin;
    public Guid SessionId { get; set; } = Guid.NewGuid();
    public string? IpAddress => "127.0.0.1";
    public bool IsInRole(string role) => Role == role;
}

public class TestClock : IClock
{
    public DateTime UtcNow { get; set; } = new(2026, 12, 3, 15, 0, 0, DateTimeKind.Utc);
    public DateOnly Today => DateOnly.FromDateTime(UtcNow);
    public (DateTime From, DateTime To) DayRangeUtc(DateOnly day) => RangeUtc(day, day);
    public (DateTime From, DateTime To) RangeUtc(DateOnly from, DateOnly to) =>
        (from.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc), to.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc));
}

public class CapturingEmailSender : IEmailSender
{
    public List<(string To, string Subject, string Body)> Sent { get; } = new();

    public Task SendAsync(string to, string subject, string htmlBody, CancellationToken ct = default)
    {
        Sent.Add((to, subject, htmlBody));
        return Task.CompletedTask;
    }
}

/// <summary>
/// Doble de los stored procedures para el proveedor InMemory: replica la lógica de los SP
/// (la versión real se ejecuta en SQL Server y se valida con Postman/Newman).
/// </summary>
public class InMemoryStoredProcedures : IStoredProcedures
{
    private readonly AppDbContext _db;

    public InMemoryStoredProcedures(AppDbContext db) => _db = db;

    public async Task AssignUserToCashAsync(int cashId, int userId, int assignedBy, CancellationToken ct = default)
    {
        if (await _db.UserCashes.CountAsync(u => u.CashId == cashId, ct) >= SecurityPolicy.MaxUsersPerCash)
            throw new Domain.Exceptions.ConflictException("La caja ya tiene asignado el máximo de 2 cajeros.");
        _db.UserCashes.Add(new UserCash { CashId = cashId, UserId = userId, AssignedBy = assignedBy, AssignDate = DateTime.UtcNow });
        await _db.SaveChangesAsync(ct);
    }

    public async Task<int> OpenCashSessionAsync(int cashId, int userId, int staleMinutes, CancellationToken ct = default)
    {
        var open = await _db.CashSessions.FirstOrDefaultAsync(s => s.CashId == cashId && s.EndDate == null, ct);
        if (open is not null && open.UserId != userId)
            throw new Domain.Exceptions.ConflictException("La caja está siendo operada por otro usuario.");
        if (open is not null) return open.CashSessionId;
        var session = new CashSession { CashId = cashId, UserId = userId, StartDate = DateTime.UtcNow, LastActivity = DateTime.UtcNow };
        _db.CashSessions.Add(session);
        await _db.SaveChangesAsync(ct);
        return session.CashSessionId;
    }

    public async Task<int> CreateTurnAsync(int cashId, string attentionTypeId, int gestorId, DateOnly turnDate, DateTime createdAt,
        CancellationToken ct = default)
    {
        var count = await _db.Turns.IgnoreQueryFilters().CountAsync(t => t.TurnDate == turnDate && t.AttentionTypeId == attentionTypeId, ct);
        var turn = new Turn
        {
            Description = Domain.Rules.TurnRules.BuildDescription(attentionTypeId, count + 1),
            Date = createdAt, TurnDate = turnDate, CashId = cashId, UserGestorId = gestorId,
            AttentionTypeId = attentionTypeId, StatusId = TurnStatuses.Pending
        };
        _db.Turns.Add(turn);
        await _db.SaveChangesAsync(ct);
        return turn.TurnId;
    }

    public async Task<int> ChangeContractServiceAsync(int contractId, int newServiceId, int userId, DateTime changeDate,
        CancellationToken ct = default)
    {
        var old = await _db.Contracts.FirstAsync(c => c.ContractId == contractId, ct);
        old.StatusId = ContractStatuses.Replaced;
        var renewed = new Contract
        {
            StartDate = changeDate, EndDate = old.EndDate, ServiceId = newServiceId, StatusId = ContractStatuses.Renewal,
            ClientId = old.ClientId, MethodPaymentId = old.MethodPaymentId, PreviousContractId = old.ContractId,
            UserCreate = userId, CreationDate = changeDate
        };
        _db.Contracts.Add(renewed);
        await _db.SaveChangesAsync(ct);
        return renewed.ContractId;
    }

    public async Task<bool> LockCashSessionAsync(int cashId, int userId, DateTime now, CancellationToken ct = default)
    {
        var session = await _db.CashSessions.FirstOrDefaultAsync(s => s.CashId == cashId && s.UserId == userId && s.EndDate == null, ct);
        if (session is null) return false;
        session.LastActivity = now;
        await _db.SaveChangesAsync(ct);
        return true;
    }

    /// <summary>InMemory no tiene bloqueos de fila: el bloqueo real se verifica contra SQL Server (audit/endpoint-audit.mjs).</summary>
    public Task LockUserAsync(int userId, CancellationToken ct = default) => Task.CompletedTask;

    public Task<int> TurnsAttendedAsync(int userId, string roleName, DateTime fromUtc, DateTime toUtc, CancellationToken ct = default) =>
        _db.Turns.CountAsync(t => t.StatusId == TurnStatuses.Attended && t.AttendedAt >= fromUtc && t.AttendedAt < toUtc &&
                                  (roleName == Roles.Admin || (roleName == Roles.Manager && t.UserGestorId == userId) ||
                                   (roleName == Roles.Cashier && t.UserCashierId == userId)), ct);
}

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
    public SpreadsheetReader Reader { get; } = new();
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
            Username = username, FullName = username, Email = $"{username}@test.local",
            Password = Hasher.Hash(Password), RolId = rolId, StatusId = UserStatuses.Active, CreationDate = Clock.UtcNow
        };
        Db.Users.Add(user);
        return user;
    }

    public void Dispose() => Db.Dispose();
}
