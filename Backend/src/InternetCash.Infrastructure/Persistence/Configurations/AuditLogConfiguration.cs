using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class AuditLogConfiguration : IEntityTypeConfiguration<AuditLog>
{
    public void Configure(EntityTypeBuilder<AuditLog> b)
    {
        // Sin FK a user: el registro debe sobrevivir a cualquier cambio del usuario y no bloquear nada.
        b.ToTable("auditlog");
        b.HasKey(x => x.AuditLogId);
        b.Property(x => x.Action).HasMaxLength(FieldLengths.Audit.Action).IsRequired();
        b.Property(x => x.EntityType).HasMaxLength(FieldLengths.Audit.EntityType).IsRequired();
        b.Property(x => x.EntityId).HasMaxLength(FieldLengths.Audit.EntityId);
        b.Property(x => x.Details).HasMaxLength(FieldLengths.Audit.Details);
        b.Property(x => x.IpAddress).HasMaxLength(FieldLengths.Users.IpAddress);
        b.Property(x => x.CorrelationId).HasMaxLength(FieldLengths.Audit.CorrelationId);
        b.HasIndex(x => x.OccurredAt);
        b.HasIndex(x => new { x.EntityType, x.EntityId });
        b.HasIndex(x => new { x.UserId, x.OccurredAt });
    }
}
