using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;

namespace InternetCash.Application.Abstractions;

public interface IAppDbContext
{
    DbSet<Rol> Roles { get; }
    DbSet<UserStatus> UserStatuses { get; }
    DbSet<User> Users { get; }
    DbSet<UserSession> UserSessions { get; }
    DbSet<PasswordReset> PasswordResets { get; }
    DbSet<Menu> Menus { get; }
    DbSet<RolMenu> RolMenus { get; }
    DbSet<Cash> Cashes { get; }
    DbSet<UserCash> UserCashes { get; }
    DbSet<CashSession> CashSessions { get; }
    DbSet<AttentionType> AttentionTypes { get; }
    DbSet<AttentionStatus> AttentionStatuses { get; }
    DbSet<Turn> Turns { get; }
    DbSet<Attention> Attentions { get; }
    DbSet<Client> Clients { get; }
    DbSet<Service> Services { get; }
    DbSet<Device> Devices { get; }
    DbSet<StatusContract> StatusContracts { get; }
    DbSet<MethodPayment> MethodPayments { get; }
    DbSet<Contract> Contracts { get; }
    DbSet<Payment> Payments { get; }

    DatabaseFacade Database { get; }
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}

/// <summary>Usuario autenticado en la petición actual.</summary>
public interface ICurrentUser
{
    int UserId { get; }
    string Role { get; }
    Guid SessionId { get; }
    string? IpAddress { get; }
    bool IsInRole(string role);
}

public interface IPasswordHasher
{
    string Hash(string password);
    bool Verify(string password, string hash);
}

public record AccessToken(string Token, DateTime ExpiresAt);

public interface ITokenService
{
    AccessToken CreateToken(User user, string roleName, Guid sessionId);
}

public interface IEmailSender
{
    Task SendAsync(string to, string subject, string htmlBody, CancellationToken ct = default);
}

/// <summary>Lee archivos .xlsx o .csv como filas con cabeceras normalizadas en minúsculas.</summary>
public interface ISpreadsheetReader
{
    IReadOnlyList<IReadOnlyDictionary<string, string>> Read(Stream content, string fileName);
}

/// <summary>Reloj del negocio: fechas en UTC y "día" según la zona horaria configurada.</summary>
public interface IClock
{
    DateTime UtcNow { get; }
    DateOnly Today { get; }
    /// <summary>Rango UTC [inicio, fin) del día de negocio indicado.</summary>
    (DateTime From, DateTime To) DayRangeUtc(DateOnly day);
    (DateTime From, DateTime To) RangeUtc(DateOnly from, DateOnly to);
}

/// <summary>Procedimientos almacenados y funciones de SQL Server.</summary>
public interface IStoredProcedures
{
    Task AssignUserToCashAsync(int cashId, int userId, int assignedBy, CancellationToken ct = default);
    Task<int> OpenCashSessionAsync(int cashId, int userId, int staleMinutes, CancellationToken ct = default);
    Task<int> CreateTurnAsync(int cashId, string attentionTypeId, int gestorId, DateOnly turnDate, DateTime createdAt, CancellationToken ct = default);
    Task<int> ChangeContractServiceAsync(int contractId, int newServiceId, int userId, DateTime changeDate, CancellationToken ct = default);
    Task<int> TurnsAttendedAsync(int userId, string roleName, DateTime fromUtc, DateTime toUtc, CancellationToken ct = default);

    /// <summary>
    /// Verifica y bloquea (bloqueo exclusivo de fila hasta el fin de la transacción actual) la sesión de caja abierta
    /// del usuario, registrando actividad. Devuelve false si el usuario no tiene abierta la caja.
    /// Serializa las operaciones concurrentes sobre la caja y los cierres de sesión.
    /// </summary>
    Task<bool> LockCashSessionAsync(int cashId, int userId, DateTime now, CancellationToken ct = default);

    /// <summary>Bloqueo exclusivo de la fila del usuario hasta el fin de la transacción actual (serializa sus inicios de sesión).</summary>
    Task LockUserAsync(int userId, CancellationToken ct = default);
}

public class AppOptions
{
    public const string Section = "App";
    public string FrontendUrl { get; set; } = "http://localhost:4200";
    public string TimeZone { get; set; } = "America/Guayaquil";
    public int PasswordResetMinutes { get; set; } = 30;
}
