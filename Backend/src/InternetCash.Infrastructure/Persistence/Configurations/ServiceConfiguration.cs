using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class ServiceConfiguration : IEntityTypeConfiguration<Service>
{
    public void Configure(EntityTypeBuilder<Service> b)
    {
        b.ToTable("service");
        b.HasKey(x => x.ServiceId);
        b.Property(x => x.ServiceName).HasMaxLength(FieldLengths.Services.Name).IsRequired();
        b.Property(x => x.ServiceDescription).HasMaxLength(FieldLengths.Services.Description).IsRequired();
        b.Property(x => x.Price).HasPrecision(BusinessLimits.MoneyPrecision, BusinessLimits.MoneyScale);
        b.HasIndex(x => x.ServiceName).IsUnique().HasFilter("[isdeleted] = 0");
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}
