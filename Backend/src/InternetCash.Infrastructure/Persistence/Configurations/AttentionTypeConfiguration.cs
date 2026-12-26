using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class AttentionTypeConfiguration : IEntityTypeConfiguration<AttentionType>
{
    public void Configure(EntityTypeBuilder<AttentionType> b)
    {
        b.ToTable("attentiontype");
        b.HasKey(x => x.AttentionTypeId);
        b.Property(x => x.AttentionTypeId).HasMaxLength(FieldLengths.CatalogCode).IsUnicode(false);
        b.Property(x => x.Description).HasMaxLength(FieldLengths.Turns.AttentionTypeDescription).IsRequired();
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
