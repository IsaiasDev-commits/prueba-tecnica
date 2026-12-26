using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Abstractions;

public interface IAppDbContext
{
    DbSet<Rol> Roles { get; }
    DbSet<UserStatus> UserStatuses { get; }
    DbSet<User> Users { get; }
    DbSet<UserSession> UserSessions { get; }
    DbSet<PasswordReset> PasswordResets { get; }
    DbSet<RefreshToken> RefreshTokens { get; }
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
    DbSet<AuditLog> AuditLogs { get; }
    DbSet<ImportJob> ImportJobs { get; }
    DbSet<ImportJobError> ImportJobErrors { get; }
    DbSet<UserInvitation> UserInvitations { get; }

    /// <summary>Deja de seguir las entidades cargadas (procesos largos por lotes).</summary>
    void ClearChangeTracker();

    /// <summary>Abre una transacción explícita (las operaciones que bloquean filas o agrupan varios guardados).</summary>
    Task<IAppTransaction> BeginTransactionAsync(CancellationToken ct = default);

    /// <summary>
    /// Guarda los cambios. Una violación de índice único se lanza como <see cref="UniqueConstraintViolationException"/>
    /// y un conflicto de concurrencia optimista como <c>DbUpdateConcurrencyException</c>.
    /// </summary>
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}
