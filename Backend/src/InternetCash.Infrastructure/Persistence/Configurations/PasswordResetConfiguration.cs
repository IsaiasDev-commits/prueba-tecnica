using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class PasswordResetConfiguration : IEntityTypeConfiguration<PasswordReset>
{
    public void Configure(EntityTypeBuilder<PasswordReset> b)
    {
        b.ToTable("passwordreset");
        b.HasKey(x => x.PasswordResetId);
        b.Property(x => x.UserId).HasColumnName("user_userid");
        b.Property(x => x.TokenHash).HasMaxLength(FieldLengths.Users.ResetTokenHash).IsUnicode(false).IsRequired();
        b.HasIndex(x => x.TokenHash).IsUnique();
        // Token de concurrencia: el UPDATE incluye "WHERE usedat IS NULL" → consumo atómico de un solo uso.
        b.Property(x => x.UsedAt).IsConcurrencyToken();
        b.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId);
    }
}
