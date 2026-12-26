using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class CashSessionConfiguration : IEntityTypeConfiguration<CashSession>
{
    public void Configure(EntityTypeBuilder<CashSession> b)
    {
        b.ToTable("cashsession");
        b.HasKey(x => x.CashSessionId);
        b.Property(x => x.CashId).HasColumnName("cash_cashid");
        b.Property(x => x.UserId).HasColumnName("user_userid");
        b.HasOne(x => x.Cash).WithMany().HasForeignKey(x => x.CashId);
        b.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId);
        // Arqueo: fondo inicial, efectivo esperado y declarado al cierre, y observación.
        b.Property(x => x.OpeningAmount).HasPrecision(BusinessLimits.MoneyPrecision, BusinessLimits.MoneyScale).HasDefaultValue(0m);
        b.Property(x => x.ExpectedCash).HasPrecision(BusinessLimits.MoneyPrecision, BusinessLimits.MoneyScale);
        b.Property(x => x.DeclaredCash).HasPrecision(BusinessLimits.MoneyPrecision, BusinessLimits.MoneyScale);
        b.Property(x => x.CloseNote).HasMaxLength(FieldLengths.Cashes.CloseNote);
        b.Ignore(x => x.IsOpen);
        b.Ignore(x => x.Difference);
        // Historial de arqueos por fecha de apertura.
        b.HasIndex(x => x.StartDate);
        // Garantía a nivel de BD: una sola sesión abierta por caja y por cajero.
        b.HasIndex(x => x.CashId).IsUnique().HasFilter("[enddate] IS NULL").HasDatabaseName("UX_cashsession_open_cash");
        b.HasIndex(x => x.UserId).IsUnique().HasFilter("[enddate] IS NULL").HasDatabaseName("UX_cashsession_open_user");
    }
}
