using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

internal class ImportJobConfiguration : IEntityTypeConfiguration<ImportJob>
{
    public void Configure(EntityTypeBuilder<ImportJob> b)
    {
        b.ToTable("importjob");
        b.HasKey(x => x.ImportJobId);
        b.Property(x => x.ImportJobId).ValueGeneratedNever();
        b.Property(x => x.Kind).HasMaxLength(FieldLengths.Imports.Kind).IsUnicode(false).IsRequired();
        b.Property(x => x.Status).HasMaxLength(FieldLengths.Imports.Status).IsUnicode(false).IsRequired();
        b.Property(x => x.FileName).HasMaxLength(FieldLengths.Imports.FileName).IsRequired();
        b.Property(x => x.FileSha256).HasMaxLength(FieldLengths.Imports.Sha256).IsUnicode(false).IsRequired();
        b.Property(x => x.StoredFileName).HasMaxLength(FieldLengths.Imports.StoredFileName).IsUnicode(false);
        b.Property(x => x.CreatedBy).HasColumnName("user_createdby");
        b.Property(x => x.FailureReason).HasMaxLength(FieldLengths.Imports.FailureReason);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedBy);
        // Reclamo de trabajos (estado + antigüedad) y listado por usuario.
        b.HasIndex(x => new { x.Status, x.CreatedAt });
        b.HasIndex(x => new { x.CreatedBy, x.CreatedAt });
        // Idempotencia: el mismo archivo del mismo usuario solo tiene un trabajo vivo (uno fallido se puede repetir).
        b.HasIndex(x => new { x.CreatedBy, x.Kind, x.FileSha256 }).IsUnique().HasFilter("[status] <> 'Failed'");
    }
}
