using InternetCash.Application.Abstractions;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InternetCash.Infrastructure.Persistence.Configurations;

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
        b.Property(x => x.Name).HasMaxLength(FieldLengths.Clients.Name).IsRequired();
        b.Property(x => x.LastName).HasMaxLength(FieldLengths.Clients.LastName).IsRequired();
        b.Property(x => x.Identification).HasMaxLength(FieldLengths.Clients.Identification).IsUnicode(false).IsRequired();
        b.Property(x => x.Email).HasMaxLength(FieldLengths.Clients.Email).IsRequired();
        b.Property(x => x.PhoneNumber).HasMaxLength(FieldLengths.Clients.PhoneNumber).IsUnicode(false).IsRequired();
        b.Property(x => x.Address).HasMaxLength(FieldLengths.Clients.Address).IsRequired();
        b.Property(x => x.ReferenceAddress).HasMaxLength(FieldLengths.Clients.Address).IsRequired();
        b.HasIndex(x => x.Identification).IsUnique();
        // Búsqueda por texto sin el coste de comparar con la intercalación CI_AS fila a fila.
        b.Property<string>(ShadowProperties.ClientSearchText).HasColumnName("searchtext").HasMaxLength(400)
            .HasComputedColumnSql("UPPER(CONCAT([name], N' ', [lastname], N' ', [email])) COLLATE Latin1_General_100_BIN2", stored: true);
        // Listado paginado por apellido y nombre. isdeleted y searchtext incluidos: el filtro, el total y la búsqueda
        // paginada recorren solo el índice (sin key lookup por fila: 61 → 8 ms en 100k clientes).
        b.HasIndex(x => new { x.LastName, x.Name }).IncludeProperties(nameof(Client.IsDeleted), ShadowProperties.ClientSearchText);
        b.HasQueryFilter(x => !x.IsDeleted);
    }
}
