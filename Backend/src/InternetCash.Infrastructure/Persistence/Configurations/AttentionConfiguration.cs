using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class AttentionConfiguration : IEntityTypeConfiguration<Attention>
{
    public void Configure(EntityTypeBuilder<Attention> b)
    {
        b.ToTable("attention");
        b.HasKey(x => x.AttentionId);
        b.Property(x => x.TurnId).HasColumnName("turn_turnid");
        b.Property(x => x.ClientId).HasColumnName("client_clientid");
        b.Property(x => x.AttentionTypeId).HasColumnName("attentiontype_attentiontypeid").HasMaxLength(FieldLengths.CatalogCode).IsUnicode(false);
        b.Property(x => x.AttentionStatusId).HasColumnName("attentionstatus_statusid").HasMaxLength(FieldLengths.CatalogCode).IsUnicode(false);
        b.Property(x => x.Detail).HasMaxLength(FieldLengths.Turns.AttentionDetail);
        b.HasOne(x => x.Turn).WithMany(t => t.Attentions).HasForeignKey(x => x.TurnId);
        b.HasOne(x => x.Client).WithMany().HasForeignKey(x => x.ClientId);
        b.HasOne(x => x.AttentionType).WithMany().HasForeignKey(x => x.AttentionTypeId);
        b.HasOne(x => x.AttentionStatus).WithMany().HasForeignKey(x => x.AttentionStatusId);
        b.HasOne(x => x.UserCashier).WithMany().HasForeignKey(x => x.UserCashierId);
        // Listado paginado por fecha descendente y rangos de fechas del dashboard. isdeleted incluido: el total de la paginación no lee la tabla.
        b.HasIndex(x => x.AttentionDate).IncludeProperties(x => x.IsDeleted);
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}
