using InternetCash.Application.Abstractions;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;

namespace InternetCash.Infrastructure.Persistence;

public class AppDbContext : DbContext, IAppDbContext
{
    private readonly IAuditActor? _auditActor;
    private readonly IClock? _clock;

    /// <summary>
    /// Sin <paramref name="auditActor"/> (pruebas unitarias, herramientas de diseño) no se audita; la API siempre
    /// lo registra.
    /// </summary>
    public AppDbContext(DbContextOptions<AppDbContext> options, IAuditActor? auditActor = null, IClock? clock = null) : base(options)
    {
        _auditActor = auditActor;
        _clock = clock;
    }

    public DbSet<Rol> Roles => Set<Rol>();
    public DbSet<UserStatus> UserStatuses => Set<UserStatus>();
    public DbSet<User> Users => Set<User>();
    public DbSet<UserSession> UserSessions => Set<UserSession>();
    public DbSet<PasswordReset> PasswordResets => Set<PasswordReset>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<Menu> Menus => Set<Menu>();
    public DbSet<RolMenu> RolMenus => Set<RolMenu>();
    public DbSet<Cash> Cashes => Set<Cash>();
    public DbSet<UserCash> UserCashes => Set<UserCash>();
    public DbSet<CashSession> CashSessions => Set<CashSession>();
    public DbSet<AttentionType> AttentionTypes => Set<AttentionType>();
    public DbSet<AttentionStatus> AttentionStatuses => Set<AttentionStatus>();
    public DbSet<Turn> Turns => Set<Turn>();
    public DbSet<Attention> Attentions => Set<Attention>();
    public DbSet<Client> Clients => Set<Client>();
    public DbSet<Service> Services => Set<Service>();
    public DbSet<Device> Devices => Set<Device>();
    public DbSet<StatusContract> StatusContracts => Set<StatusContract>();
    public DbSet<MethodPayment> MethodPayments => Set<MethodPayment>();
    public DbSet<Contract> Contracts => Set<Contract>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<ImportJob> ImportJobs => Set<ImportJob>();
    public DbSet<ImportJobError> ImportJobErrors => Set<ImportJobError>();
    public DbSet<UserInvitation> UserInvitations => Set<UserInvitation>();

    public void ClearChangeTracker() => ChangeTracker.Clear();

    public async Task<IAppTransaction> BeginTransactionAsync(CancellationToken ct = default) =>
        new EfTransaction(await Database.BeginTransactionAsync(ct));

    /// <summary>
    /// Guarda y, si hay cambios auditables, escribe su auditoría en la misma transacción (la del llamador o una
    /// propia): o se guardan ambos o ninguno.
    /// </summary>
    public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        if (_auditActor is null) return await SaveCoreAsync(acceptAllChangesOnSuccess, cancellationToken);

        StampExplicitEvents();
        var pending = ChangeAudit.Capture(ChangeTracker);
        if (pending.Count == 0) return await SaveCoreAsync(acceptAllChangesOnSuccess, cancellationToken);

        // Dos escrituras (la segunda necesita las claves generadas por la primera) dentro de una transacción.
        var ownTransaction = Database.CurrentTransaction is null ? await Database.BeginTransactionAsync(cancellationToken) : null;
        try
        {
            var saved = await SaveCoreAsync(true, cancellationToken);
            AuditLogs.AddRange(pending.Select(ChangeAudit.ToLog));
            StampExplicitEvents();
            await SaveCoreAsync(acceptAllChangesOnSuccess, cancellationToken);
            if (ownTransaction is not null) await ownTransaction.CommitAsync(cancellationToken);
            return saved;
        }
        finally
        {
            if (ownTransaction is not null) await ownTransaction.DisposeAsync();
        }
    }

    /// <summary>Completa quién, cuándo, desde dónde y en qué petición en los registros de auditoría nuevos.</summary>
    private void StampExplicitEvents()
    {
        foreach (var entry in ChangeTracker.Entries<AuditLog>().Where(e => e.State == EntityState.Added))
        {
            var log = entry.Entity;
            if (log.OccurredAt == default) log.OccurredAt = _clock?.UtcNow ?? DateTime.UtcNow;
            log.UserId ??= _auditActor?.UserId;
            log.IpAddress ??= _auditActor?.IpAddress;
            log.CorrelationId ??= ChangeAudit.Truncate(_auditActor?.CorrelationId, FieldLengths.Audit.CorrelationId);
            log.Details = ChangeAudit.Truncate(log.Details, FieldLengths.Audit.Details);
        }
    }

    /// <summary>Guarda traduciendo las violaciones de unicidad de SQL Server (2601/2627) al puerto de Application.</summary>
    private async Task<int> SaveCoreAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken)
    {
        try
        {
            return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
        }
        catch (DbUpdateException ex) when (ex is not DbUpdateConcurrencyException && SqlServerErrors.IsUniqueViolation(ex))
        {
            throw new UniqueConstraintViolationException(ex);
        }
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(AppDbContext).Assembly);

        foreach (var entity in modelBuilder.Model.GetEntityTypes())
        {
            // Columnas en minúsculas como en el esquema propuesto (salvo nombres explícitos de FK).
            foreach (var property in entity.GetProperties())
            {
                if (property.FindAnnotation(RelationalAnnotationNames.ColumnName) is null)
                    property.SetColumnName(property.Name.ToLowerInvariant());
            }

            // Sin borrados en cascada: todas las eliminaciones son lógicas.
            foreach (var fk in entity.GetForeignKeys())
                fk.DeleteBehavior = DeleteBehavior.Restrict;
        }
    }
}
