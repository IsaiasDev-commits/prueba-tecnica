using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PagingIndexesAndClientSearch : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "searchtext",
                table: "client",
                type: "nvarchar(400)",
                maxLength: 400,
                nullable: true,
                computedColumnSql: "UPPER(CONCAT([name], N' ', [lastname], N' ', [email])) COLLATE Latin1_General_100_BIN2",
                stored: true);

            migrationBuilder.CreateIndex(
                name: "IX_turn_turndate_desc_turnid",
                table: "turn",
                columns: new[] { "turndate", "turnid" },
                descending: new[] { true, false })
                .Annotation("SqlServer:Include", new[] { "isdeleted" });

            migrationBuilder.CreateIndex(
                name: "IX_payments_paymentdate",
                table: "payments",
                column: "paymentdate")
                .Annotation("SqlServer:Include", new[] { "isdeleted" });

            migrationBuilder.CreateIndex(
                name: "IX_client_lastname_name",
                table: "client",
                columns: new[] { "lastname", "name" })
                .Annotation("SqlServer:Include", new[] { "isdeleted" });

            migrationBuilder.CreateIndex(
                name: "IX_attention_attentiondate",
                table: "attention",
                column: "attentiondate")
                .Annotation("SqlServer:Include", new[] { "isdeleted" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_turn_turndate_desc_turnid",
                table: "turn");

            migrationBuilder.DropIndex(
                name: "IX_payments_paymentdate",
                table: "payments");

            migrationBuilder.DropIndex(
                name: "IX_client_lastname_name",
                table: "client");

            migrationBuilder.DropIndex(
                name: "IX_attention_attentiondate",
                table: "attention");

            migrationBuilder.DropColumn(
                name: "searchtext",
                table: "client");
        }
    }
}
