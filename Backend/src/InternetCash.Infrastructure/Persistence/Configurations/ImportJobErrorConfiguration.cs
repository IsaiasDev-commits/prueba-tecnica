using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class ImportJobErrorConfiguration : IEntityTypeConfiguration<ImportJobError>
{
    public void Configure(EntityTypeBuilder<ImportJobError> b)
    {
        b.ToTable("importjoberror");
        b.HasKey(x => x.ImportJobErrorId);
        b.Property(x => x.ImportJobId).HasColumnName("importjob_importjobid");
        b.Property(x => x.Message).HasMaxLength(FieldLengths.Imports.ErrorMessage).IsRequired();
        b.HasOne<ImportJob>().WithMany().HasForeignKey(x => x.ImportJobId);
        b.HasIndex(x => new { x.ImportJobId, x.RowNumber });
    }
}
