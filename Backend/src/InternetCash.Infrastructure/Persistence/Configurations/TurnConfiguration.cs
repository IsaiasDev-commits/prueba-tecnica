using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class TurnConfiguration : IEntityTypeConfiguration<Turn>
{
    public void Configure(EntityTypeBuilder<Turn> b)
    {
        b.ToTable("turn", t => t.HasCheckConstraint("CK_turn_description",
            "[description] COLLATE Latin1_General_BIN LIKE '[A-Z][A-Z][0-9][0-9][0-9][0-9]'"));
        b.HasKey(x => x.TurnId);
        b.Property(x => x.Description).HasMaxLength(FieldLengths.Turns.Code).IsUnicode(false).IsRequired();
        b.Property(x => x.CashId).HasColumnName("cash_cashid");
        b.Property(x => x.AttentionTypeId).HasColumnName("attentiontype_attentiontypeid").HasMaxLength(FieldLengths.CatalogCode).IsUnicode(false);
        b.Property(x => x.StatusId).HasColumnName("attentionstatus_statusid").HasMaxLength(FieldLengths.CatalogCode).IsUnicode(false);
        b.Property(x => x.RowVersion).IsRowVersion();
        b.HasOne(x => x.Cash).WithMany(c => c.Turns).HasForeignKey(x => x.CashId);
        b.HasOne(x => x.UserGestor).WithMany().HasForeignKey(x => x.UserGestorId);
        b.HasOne(x => x.UserCashier).WithMany().HasForeignKey(x => x.UserCashierId);
        b.HasOne(x => x.AttentionType).WithMany().HasForeignKey(x => x.AttentionTypeId);
        b.HasOne(x => x.Status).WithMany().HasForeignKey(x => x.StatusId);
        b.HasIndex(x => new { x.Description, x.TurnDate }).IsUnique();
        b.HasIndex(x => new { x.TurnDate, x.AttentionTypeId });
        b.HasIndex(x => new { x.CashId, x.TurnDate, x.StatusId });
        // Listado paginado: fecha descendente y, dentro del día, orden de llegada. isdeleted incluido para el total.
        b.HasIndex(x => new { x.TurnDate, x.TurnId }, "IX_turn_turndate_desc_turnid").IsDescending(true, false).IncludeProperties(x => x.IsDeleted);
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}
