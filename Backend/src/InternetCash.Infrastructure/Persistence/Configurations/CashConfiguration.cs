using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class CashConfiguration : IEntityTypeConfiguration<Cash>
{
    public void Configure(EntityTypeBuilder<Cash> b)
    {
        b.ToTable("cash");
        b.HasKey(x => x.CashId);
        b.Property(x => x.CashDescription).HasMaxLength(FieldLengths.Cashes.Description).IsRequired();
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}
