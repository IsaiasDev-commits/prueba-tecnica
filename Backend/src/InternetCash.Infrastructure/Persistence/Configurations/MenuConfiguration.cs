using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class MenuConfiguration : IEntityTypeConfiguration<Menu>
{
    public void Configure(EntityTypeBuilder<Menu> b)
    {
        b.ToTable("menu");
        b.HasKey(x => x.MenuId);
        b.Property(x => x.MenuId).ValueGeneratedNever();
        b.Property(x => x.Title).HasMaxLength(FieldLengths.Menus.Title).IsRequired();
        b.Property(x => x.Route).HasMaxLength(FieldLengths.Menus.Route).IsRequired();
        b.Property(x => x.Icon).HasMaxLength(FieldLengths.Menus.Icon).IsRequired();
        b.HasData(
            new Menu { MenuId = 1, Title = "Inicio", Route = "/home", Icon = "bi-house-door", MenuOrder = 1 },
            new Menu { MenuId = 2, Title = "Dashboard", Route = "/dashboard", Icon = "bi-speedometer2", MenuOrder = 2 },
            new Menu { MenuId = 3, Title = "Usuarios", Route = "/admin/users", Icon = "bi-people", MenuOrder = 3 },
            new Menu { MenuId = 4, Title = "Cajas", Route = "/admin/cashes", Icon = "bi-safe", MenuOrder = 4 },
            new Menu { MenuId = 5, Title = "Servicios", Route = "/admin/services", Icon = "bi-router", MenuOrder = 5 },
            new Menu { MenuId = 6, Title = "Catálogos", Route = "/admin/catalogs", Icon = "bi-journal-text", MenuOrder = 6 },
            new Menu { MenuId = 7, Title = "Asignación de cajas", Route = "/manager/cashes", Icon = "bi-person-badge", MenuOrder = 7 },
            new Menu { MenuId = 8, Title = "Turnos", Route = "/manager/turns", Icon = "bi-ticket-perforated", MenuOrder = 8 },
            new Menu { MenuId = 9, Title = "Usuarios", Route = "/manager/users", Icon = "bi-person-plus", MenuOrder = 9 },
            new Menu { MenuId = 10, Title = "Procesos de caja", Route = "/cashier/cash", Icon = "bi-cash-coin", MenuOrder = 10 },
            new Menu { MenuId = 11, Title = "Clientes", Route = "/cashier/clients", Icon = "bi-person-vcard", MenuOrder = 11 },
            // El frontend agrupa por módulo de la ruta, así que el orden solo cuenta dentro de cada grupo.
            new Menu { MenuId = 12, Title = "Arqueos de caja", Route = "/reports/cash-sessions", Icon = "bi-calculator", MenuOrder = 20 },
            new Menu { MenuId = 13, Title = "Resumen diario", Route = "/reports/daily-income", Icon = "bi-graph-up", MenuOrder = 21 },
            new Menu { MenuId = 14, Title = "Exportar reportes", Route = "/reports/export", Icon = "bi-download", MenuOrder = 22 },
            new Menu { MenuId = 15, Title = "Auditoría", Route = "/admin/audit", Icon = "bi-shield-check", MenuOrder = 23 });
    }
}
