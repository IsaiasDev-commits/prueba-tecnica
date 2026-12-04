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
        b.Property(x => x.RolName).HasMaxLength(50).IsRequired();
        b.HasIndex(x => x.RolName).IsUnique();
        b.HasData(
            new Rol { RolId = Roles.AdminId, RolName = Roles.Admin },
            new Rol { RolId = Roles.ManagerId, RolName = Roles.Manager },
            new Rol { RolId = Roles.CashierId, RolName = Roles.Cashier });
    }
}

internal class UserStatusConfiguration : IEntityTypeConfiguration<UserStatus>
{
    public void Configure(EntityTypeBuilder<UserStatus> b)
    {
        b.ToTable("userstatus");
        b.HasKey(x => x.StatusId);
        b.Property(x => x.StatusId).HasMaxLength(3).IsUnicode(false);
        b.Property(x => x.Description).HasMaxLength(50).IsRequired();
        b.HasData(
            new UserStatus { StatusId = UserStatuses.Active, Description = "Activo" },
            new UserStatus { StatusId = UserStatuses.Inactive, Description = "Inactivo" },
            new UserStatus { StatusId = UserStatuses.Blocked, Description = "Bloqueado" },
            new UserStatus { StatusId = UserStatuses.Pending, Description = "Pendiente de aprobación" });
    }
}

internal class UserConfiguration : IEntityTypeConfiguration<User>
{
    public void Configure(EntityTypeBuilder<User> b)
    {
        b.ToTable("user", t =>
        {
            t.HasCheckConstraint("CK_user_username", "LEN([username]) BETWEEN 8 AND 20");
        });
        b.HasKey(x => x.UserId);
        b.Property(x => x.Username).HasMaxLength(20).IsRequired();
        b.Property(x => x.FullName).HasMaxLength(100).IsRequired();
        b.Property(x => x.Email).HasMaxLength(100).IsRequired();
        b.Property(x => x.Password).HasMaxLength(100).IsRequired();
        b.Property(x => x.RolId).HasColumnName("rol_rolid");
        b.Property(x => x.StatusId).HasColumnName("userstatus_statusid").HasMaxLength(3).IsUnicode(false);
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

internal class UserSessionConfiguration : IEntityTypeConfiguration<UserSession>
{
    public void Configure(EntityTypeBuilder<UserSession> b)
    {
        b.ToTable("usersession");
        b.HasKey(x => x.SessionId);
        b.Property(x => x.SessionId).ValueGeneratedNever();
        b.Property(x => x.UserId).HasColumnName("user_userid");
        b.Property(x => x.IpAddress).HasMaxLength(64);
        b.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId);
        b.HasIndex(x => new { x.UserId, x.Active });
    }
}

internal class PasswordResetConfiguration : IEntityTypeConfiguration<PasswordReset>
{
    public void Configure(EntityTypeBuilder<PasswordReset> b)
    {
        b.ToTable("passwordreset");
        b.HasKey(x => x.PasswordResetId);
        b.Property(x => x.UserId).HasColumnName("user_userid");
        b.Property(x => x.TokenHash).HasMaxLength(64).IsUnicode(false).IsRequired();
        b.HasIndex(x => x.TokenHash).IsUnique();
        // Token de concurrencia: el UPDATE incluye "WHERE usedat IS NULL" → consumo atómico de un solo uso.
        b.Property(x => x.UsedAt).IsConcurrencyToken();
        b.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId);
    }
}

internal class MenuConfiguration : IEntityTypeConfiguration<Menu>
{
    public void Configure(EntityTypeBuilder<Menu> b)
    {
        b.ToTable("menu");
        b.HasKey(x => x.MenuId);
        b.Property(x => x.MenuId).ValueGeneratedNever();
        b.Property(x => x.Title).HasMaxLength(50).IsRequired();
        b.Property(x => x.Route).HasMaxLength(100).IsRequired();
        b.Property(x => x.Icon).HasMaxLength(50).IsRequired();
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
            new Menu { MenuId = 11, Title = "Clientes", Route = "/cashier/clients", Icon = "bi-person-vcard", MenuOrder = 11 });
    }
}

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
        var admin = new[] { 1, 2, 3, 4, 5, 6 }.Select(m => new RolMenu { RolId = Roles.AdminId, MenuId = m });
        var manager = new[] { 1, 7, 8, 9 }.Select(m => new RolMenu { RolId = Roles.ManagerId, MenuId = m });
        var cashier = new[] { 1, 10, 11 }.Select(m => new RolMenu { RolId = Roles.CashierId, MenuId = m });
        b.HasData(admin.Concat(manager).Concat(cashier));
    }
}

internal class CashConfiguration : IEntityTypeConfiguration<Cash>
{
    public void Configure(EntityTypeBuilder<Cash> b)
    {
        b.ToTable("cash");
        b.HasKey(x => x.CashId);
        b.Property(x => x.CashDescription).HasMaxLength(50).IsRequired();
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}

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

internal class CashSessionConfiguration : IEntityTypeConfiguration<CashSession>
{
    public void Configure(EntityTypeBuilder<CashSession> b)
    {
        b.ToTable("cashsession");
        b.HasKey(x => x.CashSessionId);
        b.Property(x => x.CashId).HasColumnName("cash_cashid");
        b.Property(x => x.UserId).HasColumnName("user_userid");
        b.HasOne(x => x.Cash).WithMany().HasForeignKey(x => x.CashId);
        b.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId);
        // Garantía a nivel de BD: una sola sesión abierta por caja y por cajero.
        b.HasIndex(x => x.CashId).IsUnique().HasFilter("[enddate] IS NULL").HasDatabaseName("UX_cashsession_open_cash");
        b.HasIndex(x => x.UserId).IsUnique().HasFilter("[enddate] IS NULL").HasDatabaseName("UX_cashsession_open_user");
    }
}

internal class AttentionTypeConfiguration : IEntityTypeConfiguration<AttentionType>
{
    public void Configure(EntityTypeBuilder<AttentionType> b)
    {
        b.ToTable("attentiontype");
        b.HasKey(x => x.AttentionTypeId);
        b.Property(x => x.AttentionTypeId).HasMaxLength(3).IsUnicode(false);
        b.Property(x => x.Description).HasMaxLength(100).IsRequired();
        b.HasQueryFilter(x => !x.IsDeleted);
        b.HasData(
            new AttentionType { AttentionTypeId = AttentionTypes.CustomerService, Description = "Atención al cliente" },
            new AttentionType { AttentionTypeId = AttentionTypes.Hiring, Description = "Contratación de servicio" },
            new AttentionType { AttentionTypeId = AttentionTypes.ServiceChange, Description = "Cambio de servicio" },
            new AttentionType { AttentionTypeId = AttentionTypes.PaymentMethodChange, Description = "Cambio de forma de pago" },
            new AttentionType { AttentionTypeId = AttentionTypes.Cancellation, Description = "Cancelación de contrato" },
            new AttentionType { AttentionTypeId = AttentionTypes.Payment, Description = "Pago de servicio" });
    }
}

internal class AttentionStatusConfiguration : IEntityTypeConfiguration<AttentionStatus>
{
    public void Configure(EntityTypeBuilder<AttentionStatus> b)
    {
        b.ToTable("attentionstatus");
        b.HasKey(x => x.StatusId);
        b.Property(x => x.StatusId).HasMaxLength(3).IsUnicode(false);
        b.Property(x => x.Description).HasMaxLength(30).IsRequired();
        b.HasData(
            new AttentionStatus { StatusId = TurnStatuses.Pending, Description = "Pendiente" },
            new AttentionStatus { StatusId = TurnStatuses.InAttention, Description = "En atención" },
            new AttentionStatus { StatusId = TurnStatuses.Attended, Description = "Atendido" },
            new AttentionStatus { StatusId = TurnStatuses.Cancelled, Description = "Anulado" });
    }
}

internal class TurnConfiguration : IEntityTypeConfiguration<Turn>
{
    public void Configure(EntityTypeBuilder<Turn> b)
    {
        b.ToTable("turn", t => t.HasCheckConstraint("CK_turn_description",
            "[description] COLLATE Latin1_General_BIN LIKE '[A-Z][A-Z][0-9][0-9][0-9][0-9]'"));
        b.HasKey(x => x.TurnId);
        b.Property(x => x.Description).HasMaxLength(7).IsUnicode(false).IsRequired();
        b.Property(x => x.CashId).HasColumnName("cash_cashid");
        b.Property(x => x.AttentionTypeId).HasColumnName("attentiontype_attentiontypeid").HasMaxLength(3).IsUnicode(false);
        b.Property(x => x.StatusId).HasColumnName("attentionstatus_statusid").HasMaxLength(3).IsUnicode(false);
        b.Property(x => x.RowVersion).IsRowVersion();
        b.HasOne(x => x.Cash).WithMany(c => c.Turns).HasForeignKey(x => x.CashId);
        b.HasOne(x => x.UserGestor).WithMany().HasForeignKey(x => x.UserGestorId);
        b.HasOne(x => x.UserCashier).WithMany().HasForeignKey(x => x.UserCashierId);
        b.HasOne(x => x.AttentionType).WithMany().HasForeignKey(x => x.AttentionTypeId);
        b.HasOne(x => x.Status).WithMany().HasForeignKey(x => x.StatusId);
        b.HasIndex(x => new { x.Description, x.TurnDate }).IsUnique();
        b.HasIndex(x => new { x.TurnDate, x.AttentionTypeId });
        b.HasIndex(x => new { x.CashId, x.TurnDate, x.StatusId });
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}

internal class AttentionConfiguration : IEntityTypeConfiguration<Attention>
{
    public void Configure(EntityTypeBuilder<Attention> b)
    {
        b.ToTable("attention");
        b.HasKey(x => x.AttentionId);
        b.Property(x => x.TurnId).HasColumnName("turn_turnid");
        b.Property(x => x.ClientId).HasColumnName("client_clientid");
        b.Property(x => x.AttentionTypeId).HasColumnName("attentiontype_attentiontypeid").HasMaxLength(3).IsUnicode(false);
        b.Property(x => x.AttentionStatusId).HasColumnName("attentionstatus_statusid").HasMaxLength(3).IsUnicode(false);
        b.Property(x => x.Detail).HasMaxLength(500);
        b.HasOne(x => x.Turn).WithMany(t => t.Attentions).HasForeignKey(x => x.TurnId);
        b.HasOne(x => x.Client).WithMany().HasForeignKey(x => x.ClientId);
        b.HasOne(x => x.AttentionType).WithMany().HasForeignKey(x => x.AttentionTypeId);
        b.HasOne(x => x.AttentionStatus).WithMany().HasForeignKey(x => x.AttentionStatusId);
        b.HasOne(x => x.UserCashier).WithMany().HasForeignKey(x => x.UserCashierId);
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}

internal class ClientConfiguration : IEntityTypeConfiguration<Client>
{
    public void Configure(EntityTypeBuilder<Client> b)
    {
        b.ToTable("client", t =>
        {
            t.HasCheckConstraint("CK_client_identification", "LEN([identification]) BETWEEN 10 AND 13 AND [identification] NOT LIKE '%[^0-9]%'");
            t.HasCheckConstraint("CK_client_phone", "[phonenumber] LIKE '09%' AND LEN([phonenumber]) >= 10 AND [phonenumber] NOT LIKE '%[^0-9]%'");
            t.HasCheckConstraint("CK_client_address", "LEN([address]) BETWEEN 20 AND 100 AND LEN([referenceaddress]) BETWEEN 20 AND 100");
        });
        b.HasKey(x => x.ClientId);
        b.Property(x => x.Name).HasMaxLength(50).IsRequired();
        b.Property(x => x.LastName).HasMaxLength(50).IsRequired();
        b.Property(x => x.Identification).HasMaxLength(13).IsUnicode(false).IsRequired();
        b.Property(x => x.Email).HasMaxLength(120).IsRequired();
        b.Property(x => x.PhoneNumber).HasMaxLength(13).IsUnicode(false).IsRequired();
        b.Property(x => x.Address).HasMaxLength(100).IsRequired();
        b.Property(x => x.ReferenceAddress).HasMaxLength(100).IsRequired();
        b.HasIndex(x => x.Identification).IsUnique();
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}

internal class ServiceConfiguration : IEntityTypeConfiguration<Service>
{
    public void Configure(EntityTypeBuilder<Service> b)
    {
        b.ToTable("service");
        b.HasKey(x => x.ServiceId);
        b.Property(x => x.ServiceName).HasMaxLength(100).IsRequired();
        b.Property(x => x.ServiceDescription).HasMaxLength(150).IsRequired();
        b.Property(x => x.Price).HasPrecision(10, 2);
        b.HasIndex(x => x.ServiceName).IsUnique().HasFilter("[isdeleted] = 0");
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}

internal class DeviceConfiguration : IEntityTypeConfiguration<Device>
{
    public void Configure(EntityTypeBuilder<Device> b)
    {
        b.ToTable("device");
        b.HasKey(x => x.DeviceId);
        b.Property(x => x.DeviceName).HasMaxLength(50).IsRequired();
        b.Property(x => x.ServiceId).HasColumnName("service_serviceid");
        b.HasOne(x => x.Service).WithMany(s => s.Devices).HasForeignKey(x => x.ServiceId);
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}

internal class StatusContractConfiguration : IEntityTypeConfiguration<StatusContract>
{
    public void Configure(EntityTypeBuilder<StatusContract> b)
    {
        b.ToTable("statuscontract");
        b.HasKey(x => x.StatusId);
        b.Property(x => x.StatusId).HasMaxLength(3).IsUnicode(false);
        b.Property(x => x.Description).HasMaxLength(50).IsRequired();
        b.HasData(
            new StatusContract { StatusId = ContractStatuses.Current, Description = "Contrato vigente" },
            new StatusContract { StatusId = ContractStatuses.Renewal, Description = "Renovación de servicio" },
            new StatusContract { StatusId = ContractStatuses.Replaced, Description = "Contrato sustituido" },
            new StatusContract { StatusId = ContractStatuses.Cancelled, Description = "Contrato cancelado" });
    }
}

internal class MethodPaymentConfiguration : IEntityTypeConfiguration<MethodPayment>
{
    public void Configure(EntityTypeBuilder<MethodPayment> b)
    {
        b.ToTable("methodpayment");
        b.HasKey(x => x.MethodPaymentId);
        b.Property(x => x.Description).HasMaxLength(50).IsRequired();
        // Descripción única entre las vigentes: evita duplicados por altas simultáneas (como service.servicename).
        b.HasIndex(x => x.Description).IsUnique().HasFilter("[isdeleted] = 0");
        b.HasQueryFilter(x => !x.IsDeleted);
        b.HasData(
            new MethodPayment { MethodPaymentId = 1, Description = "Efectivo" },
            new MethodPayment { MethodPaymentId = 2, Description = "Tarjeta de crédito" },
            new MethodPayment { MethodPaymentId = 3, Description = "Tarjeta de débito" },
            new MethodPayment { MethodPaymentId = 4, Description = "Transferencia bancaria" });
    }
}

internal class ContractConfiguration : IEntityTypeConfiguration<Contract>
{
    public void Configure(EntityTypeBuilder<Contract> b)
    {
        b.ToTable("contract");
        b.HasKey(x => x.ContractId);
        b.Property(x => x.ServiceId).HasColumnName("service_serviceid");
        b.Property(x => x.StatusId).HasColumnName("statuscontract_statusid").HasMaxLength(3).IsUnicode(false);
        b.Property(x => x.ClientId).HasColumnName("client_clientid");
        b.Property(x => x.MethodPaymentId).HasColumnName("methodpayment_methodpaymentid");
        b.Property(x => x.RowVersion).IsRowVersion();
        b.HasOne(x => x.Service).WithMany().HasForeignKey(x => x.ServiceId);
        b.HasOne(x => x.Status).WithMany().HasForeignKey(x => x.StatusId);
        b.HasOne(x => x.Client).WithMany(c => c.Contracts).HasForeignKey(x => x.ClientId);
        b.HasOne(x => x.MethodPayment).WithMany().HasForeignKey(x => x.MethodPaymentId);
        b.HasOne<Contract>().WithMany().HasForeignKey(x => x.PreviousContractId);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserCreate);
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}

internal class PaymentConfiguration : IEntityTypeConfiguration<Payment>
{
    public void Configure(EntityTypeBuilder<Payment> b)
    {
        b.ToTable("payments");
        b.HasKey(x => x.PaymentId);
        b.Property(x => x.ClientId).HasColumnName("client_clientid");
        b.Property(x => x.ContractId).HasColumnName("contract_contractid");
        b.Property(x => x.MethodPaymentId).HasColumnName("methodpayment_methodpaymentid");
        b.Property(x => x.Amount).HasPrecision(10, 2);
        b.Property(x => x.Reference).HasMaxLength(100);
        b.HasOne(x => x.Client).WithMany().HasForeignKey(x => x.ClientId);
        b.HasOne(x => x.Contract).WithMany().HasForeignKey(x => x.ContractId);
        b.HasOne(x => x.MethodPayment).WithMany().HasForeignKey(x => x.MethodPaymentId);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserCashierId);
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}
