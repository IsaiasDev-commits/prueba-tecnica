using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class UserStatusConfiguration : IEntityTypeConfiguration<UserStatus>
{
    public void Configure(EntityTypeBuilder<UserStatus> b)
    {
        b.ToTable("userstatus");
        b.HasKey(x => x.StatusId);
        b.Property(x => x.StatusId).HasMaxLength(FieldLengths.CatalogCode).IsUnicode(false);
        b.Property(x => x.Description).HasMaxLength(FieldLengths.CatalogDescription).IsRequired();
        b.HasData(
            new UserStatus { StatusId = UserStatuses.Active, Description = "Activo" },
            new UserStatus { StatusId = UserStatuses.Inactive, Description = "Inactivo" },
            new UserStatus { StatusId = UserStatuses.Blocked, Description = "Bloqueado" },
            new UserStatus { StatusId = UserStatuses.Pending, Description = "Pendiente de aprobación" });
    }
}
