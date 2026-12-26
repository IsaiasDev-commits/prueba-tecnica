using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class RolMenuConfiguration : IEntityTypeConfiguration<RolMenu>
{
    public void Configure(EntityTypeBuilder<RolMenu> b)
    {
        b.ToTable("rolmenu");
        b.HasKey(x => new { x.RolId, x.MenuId });
        b.Property(x => x.RolId).HasColumnName("rol_rolid");
        b.Property(x => x.MenuId).HasColumnName("menu_menuid");
        b.HasOne(x => x.Rol).WithMany(r => r.RolMenus).HasForeignKey(x => x.RolId);
        b.HasOne(x => x.Menu).WithMany(m => m.RolMenus).HasForeignKey(x => x.MenuId);
        var admin = new[] { 1, 2, 3, 4, 5, 6, 12, 13, 14, 15 }.Select(m => new RolMenu { RolId = Roles.AdminId, MenuId = m });
        var manager = new[] { 1, 7, 8, 9, 12, 13, 14 }.Select(m => new RolMenu { RolId = Roles.ManagerId, MenuId = m });
        var cashier = new[] { 1, 10, 11 }.Select(m => new RolMenu { RolId = Roles.CashierId, MenuId = m });
        b.HasData(admin.Concat(manager).Concat(cashier));
    }
}
