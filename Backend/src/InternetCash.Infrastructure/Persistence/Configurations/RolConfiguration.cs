using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class RolConfiguration : IEntityTypeConfiguration<Rol>
{
    public void Configure(EntityTypeBuilder<Rol> b)
    {
        b.ToTable("rol");
        b.HasKey(x => x.RolId);
        b.Property(x => x.RolId).ValueGeneratedNever();
        b.Property(x => x.RolName).HasMaxLength(FieldLengths.Users.RolName).IsRequired();
        b.HasIndex(x => x.RolName).IsUnique();
        b.HasData(
            new Rol { RolId = Roles.AdminId, RolName = Roles.Admin },
            new Rol { RolId = Roles.ManagerId, RolName = Roles.Manager },
            new Rol { RolId = Roles.CashierId, RolName = Roles.Cashier });
    }
}
