using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ClientSearchCoveringIndex : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_client_lastname_name",
                table: "client");

            migrationBuilder.CreateIndex(
                name: "IX_client_lastname_name",
                table: "client",
                columns: new[] { "lastname", "name" })
                .Annotation("SqlServer:Include", new[] { "isdeleted", "searchtext" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_client_lastname_name",
                table: "client");

            migrationBuilder.CreateIndex(
                name: "IX_client_lastname_name",
                table: "client",
                columns: new[] { "lastname", "name" })
                .Annotation("SqlServer:Include", new[] { "isdeleted" });
        }
    }
}
