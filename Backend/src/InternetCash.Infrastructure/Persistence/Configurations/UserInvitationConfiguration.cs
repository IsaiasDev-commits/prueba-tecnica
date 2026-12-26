using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class UserInvitationConfiguration : IEntityTypeConfiguration<UserInvitation>
{
    public void Configure(EntityTypeBuilder<UserInvitation> b)
    {
        b.ToTable("userinvitation");
        b.HasKey(x => x.UserInvitationId);
        b.Property(x => x.UserId).HasColumnName("user_userid");
        b.Property(x => x.Status).HasMaxLength(FieldLengths.Imports.Status).IsUnicode(false).IsRequired();
        b.Property(x => x.LastError).HasMaxLength(FieldLengths.Imports.InvitationError);
        b.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId);
        b.HasIndex(x => new { x.Status, x.NextAttemptAt });
        b.HasIndex(x => x.UserId);
    }
}
