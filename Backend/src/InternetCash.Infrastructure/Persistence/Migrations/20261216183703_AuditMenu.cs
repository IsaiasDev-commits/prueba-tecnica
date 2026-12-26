using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AuditMenu : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.InsertData(
                table: "menu",
                columns: new[] { "menuid", "active", "icon", "menuorder", "route", "title" },
                values: new object[] { 15, true, "bi-shield-check", 23, "/admin/audit", "Auditoría" });

            migrationBuilder.InsertData(
                table: "rolmenu",
                columns: new[] { "menu_menuid", "rol_rolid" },
                values: new object[] { 15, 1 });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DeleteData(
                table: "rolmenu",
                keyColumns: new[] { "menu_menuid", "rol_rolid" },
                keyValues: new object[] { 15, 1 });

            migrationBuilder.DeleteData(
                table: "menu",
                keyColumn: "menuid",
                keyValue: 15);
        }
    }
}
