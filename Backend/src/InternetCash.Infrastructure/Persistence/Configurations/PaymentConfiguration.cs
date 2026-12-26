using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class PaymentConfiguration : IEntityTypeConfiguration<Payment>
{
    public void Configure(EntityTypeBuilder<Payment> b)
    {
        b.ToTable("payments");
        b.HasKey(x => x.PaymentId);
        b.Property(x => x.ClientId).HasColumnName("client_clientid");
        b.Property(x => x.ContractId).HasColumnName("contract_contractid");
        b.Property(x => x.MethodPaymentId).HasColumnName("methodpayment_methodpaymentid");
        b.Property(x => x.Amount).HasPrecision(BusinessLimits.MoneyPrecision, BusinessLimits.MoneyScale);
        b.Property(x => x.Reference).HasMaxLength(FieldLengths.Payments.Reference);
        b.HasOne(x => x.Client).WithMany().HasForeignKey(x => x.ClientId);
        b.HasOne(x => x.Contract).WithMany().HasForeignKey(x => x.ContractId);
        b.HasOne(x => x.MethodPayment).WithMany().HasForeignKey(x => x.MethodPaymentId);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserCashierId);
        // Sesión de caja del cobro: arqueo y resumen por caja. Incluye lo que suma el arqueo.
        b.Property(x => x.CashSessionId).HasColumnName("cashsession_cashsessionid");
        b.HasOne(x => x.CashSession).WithMany().HasForeignKey(x => x.CashSessionId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => x.CashSessionId).IncludeProperties(x => new { x.MethodPaymentId, x.Amount, x.IsDeleted });
        // Listado paginado por fecha descendente y rangos de fechas del dashboard. isdeleted incluido: el total de la paginación no lee la tabla.
        b.HasIndex(x => x.PaymentDate).IncludeProperties(x => x.IsDeleted);
        // Idempotencia: una clave por cajero. Incluye pagos anulados: reintentar devuelve el pago original.
        // La clave va primero: con el cajero delante EF daría el índice de la FK por cubierto y lo eliminaría, pero
        // este índice filtrado no contiene los pagos sin clave.
        b.Property(x => x.IdempotencyKey).HasMaxLength(FieldLengths.Payments.IdempotencyKey);
        b.Property(x => x.RequestHash).HasMaxLength(32).IsFixedLength();
        b.HasIndex(x => new { x.IdempotencyKey, x.UserCashierId }).IsUnique()
            .HasFilter("[idempotencykey] IS NOT NULL").HasDatabaseName("UX_payments_idempotencykey_cashier");
        // Anulación: quién, cuándo y por qué.
        b.Property(x => x.VoidReason).HasMaxLength(FieldLengths.Payments.VoidReason);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.VoidedBy).OnDelete(DeleteBehavior.Restrict);
        b.Ignore(x => x.IsVoided);
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}
