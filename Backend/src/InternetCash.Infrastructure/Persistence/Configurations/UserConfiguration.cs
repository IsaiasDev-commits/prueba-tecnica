using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class UserConfiguration : IEntityTypeConfiguration<User>
{
    public void Configure(EntityTypeBuilder<User> b)
    {
        b.ToTable("user", t =>
        {
            t.HasCheckConstraint("CK_user_username", "LEN([username]) BETWEEN 8 AND 20");
        });
        b.HasKey(x => x.UserId);
        b.Property(x => x.Username).HasMaxLength(FieldLengths.Users.Username).IsRequired();
        b.Property(x => x.FullName).HasMaxLength(FieldLengths.Users.FullName).IsRequired();
        b.Property(x => x.Email).HasMaxLength(FieldLengths.Users.Email).IsRequired();
        b.Property(x => x.Password).HasMaxLength(FieldLengths.Users.PasswordHash).IsRequired();
        b.Property(x => x.RolId).HasColumnName("rol_rolid");
        b.Property(x => x.StatusId).HasColumnName("userstatus_statusid").HasMaxLength(FieldLengths.CatalogCode).IsUnicode(false);
        b.Property(x => x.CreationDate).HasColumnType("datetime2");
        b.HasIndex(x => x.Username).IsUnique();
        b.HasIndex(x => x.Email).IsUnique().HasFilter("[isdeleted] = 0");
        b.HasOne(x => x.Rol).WithMany(r => r.Users).HasForeignKey(x => x.RolId);
        b.HasOne(x => x.Status).WithMany().HasForeignKey(x => x.StatusId);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserCreate);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserApproval);
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}
