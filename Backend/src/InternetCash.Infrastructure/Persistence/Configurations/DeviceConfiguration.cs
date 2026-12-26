using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class DeviceConfiguration : IEntityTypeConfiguration<Device>
{
    public void Configure(EntityTypeBuilder<Device> b)
    {
        b.ToTable("device");
        b.HasKey(x => x.DeviceId);
        b.Property(x => x.DeviceName).HasMaxLength(FieldLengths.Services.DeviceName).IsRequired();
        b.Property(x => x.ServiceId).HasColumnName("service_serviceid");
        b.HasOne(x => x.Service).WithMany(s => s.Devices).HasForeignKey(x => x.ServiceId);
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}
