using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class StatusContractConfiguration : IEntityTypeConfiguration<StatusContract>
{
    public void Configure(EntityTypeBuilder<StatusContract> b)
    {
        b.ToTable("statuscontract");
        b.HasKey(x => x.StatusId);
        b.Property(x => x.StatusId).HasMaxLength(FieldLengths.CatalogCode).IsUnicode(false);
        b.Property(x => x.Description).HasMaxLength(FieldLengths.CatalogDescription).IsRequired();
        b.HasData(
            new StatusContract { StatusId = ContractStatuses.Current, Description = "Contrato vigente" },
            new StatusContract { StatusId = ContractStatuses.Renewal, Description = "Renovación de servicio" },
            new StatusContract { StatusId = ContractStatuses.Replaced, Description = "Contrato sustituido" },
            new StatusContract { StatusId = ContractStatuses.Cancelled, Description = "Contrato cancelado" });
    }
}
