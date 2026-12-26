using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class ContractConfiguration : IEntityTypeConfiguration<Contract>
{
    public void Configure(EntityTypeBuilder<Contract> b)
    {
        b.ToTable("contract");
        b.HasKey(x => x.ContractId);
        b.Property(x => x.ServiceId).HasColumnName("service_serviceid");
        b.Property(x => x.StatusId).HasColumnName("statuscontract_statusid").HasMaxLength(FieldLengths.CatalogCode).IsUnicode(false);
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
