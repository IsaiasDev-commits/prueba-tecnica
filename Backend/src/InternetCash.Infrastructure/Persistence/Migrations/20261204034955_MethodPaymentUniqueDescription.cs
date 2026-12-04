using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class MethodPaymentUniqueDescription : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Duplicados previos (altas simultáneas antes de existir el índice): se conserva el de menor id y el resto
            // se elimina lógicamente, para que el índice pueda crearse en cualquier base existente sin perder referencias.
            migrationBuilder.Sql("""
                UPDATE m SET m.isdeleted = 1
                  FROM dbo.methodpayment m
                 WHERE m.isdeleted = 0
                   AND EXISTS (SELECT 1 FROM dbo.methodpayment o
                                WHERE o.isdeleted = 0 AND o.description = m.description
                                  AND o.methodpaymentid < m.methodpaymentid);
                """);

            migrationBuilder.CreateIndex(
                name: "IX_methodpayment_description",
                table: "methodpayment",
                column: "description",
                unique: true,
                filter: "[isdeleted] = 0");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_methodpayment_description",
                table: "methodpayment");
        }
    }
}
