using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class AttentionStatusConfiguration : IEntityTypeConfiguration<AttentionStatus>
{
    public void Configure(EntityTypeBuilder<AttentionStatus> b)
    {
        b.ToTable("attentionstatus");
        b.HasKey(x => x.StatusId);
        b.Property(x => x.StatusId).HasMaxLength(FieldLengths.CatalogCode).IsUnicode(false);
        b.Property(x => x.Description).HasMaxLength(FieldLengths.Turns.AttentionStatusDescription).IsRequired();
        b.HasData(
            new AttentionStatus { StatusId = TurnStatuses.Pending, Description = "Pendiente" },
            new AttentionStatus { StatusId = TurnStatuses.InAttention, Description = "En atención" },
            new AttentionStatus { StatusId = TurnStatuses.Attended, Description = "Atendido" },
            new AttentionStatus { StatusId = TurnStatuses.Cancelled, Description = "Anulado" });
    }
}
