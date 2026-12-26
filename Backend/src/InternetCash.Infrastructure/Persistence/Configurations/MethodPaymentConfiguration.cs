using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class MethodPaymentConfiguration : IEntityTypeConfiguration<MethodPayment>
{
    public void Configure(EntityTypeBuilder<MethodPayment> b)
    {
        b.ToTable("methodpayment");
        b.HasKey(x => x.MethodPaymentId);
        b.Property(x => x.Description).HasMaxLength(FieldLengths.Payments.MethodDescription).IsRequired();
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
