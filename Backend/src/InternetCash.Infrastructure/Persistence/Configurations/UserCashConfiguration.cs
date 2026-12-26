using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class UserCashConfiguration : IEntityTypeConfiguration<UserCash>
{
    public void Configure(EntityTypeBuilder<UserCash> b)
    {
        b.ToTable("usercash");
        b.HasKey(x => new { x.UserId, x.CashId });
        b.Property(x => x.UserId).HasColumnName("user_userid");
        b.Property(x => x.CashId).HasColumnName("cash_cashid");
        b.HasOne(x => x.User).WithMany(u => u.UserCashes).HasForeignKey(x => x.UserId);
        b.HasOne(x => x.Cash).WithMany(c => c.UserCashes).HasForeignKey(x => x.CashId);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.AssignedBy);
        b.HasIndex(x => x.CashId);
    }
}
