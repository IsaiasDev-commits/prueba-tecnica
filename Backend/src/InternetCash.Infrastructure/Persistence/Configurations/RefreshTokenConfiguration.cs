using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class RefreshTokenConfiguration : IEntityTypeConfiguration<RefreshToken>
{
    public void Configure(EntityTypeBuilder<RefreshToken> b)
    {
        b.ToTable("refreshtoken");
        b.HasKey(x => x.RefreshTokenId);
        b.Property(x => x.RefreshTokenId).ValueGeneratedNever();
        b.Property(x => x.SessionId).HasColumnName("usersession_sessionid");
        b.Property(x => x.TokenHash).HasMaxLength(FieldLengths.Users.ResetTokenHash).IsUnicode(false).IsRequired();
        b.HasIndex(x => x.TokenHash).IsUnique();
        // Consumo atómico: el UPDATE incluye "WHERE usedat IS NULL"; dos usos simultáneos no pueden rotar ambos.
        b.Property(x => x.UsedAt).IsConcurrencyToken();
        b.HasOne(x => x.Session).WithMany().HasForeignKey(x => x.SessionId);
    }
}
