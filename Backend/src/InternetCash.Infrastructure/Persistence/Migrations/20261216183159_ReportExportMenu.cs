using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ReportExportMenu : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.InsertData(
                table: "menu",
                columns: new[] { "menuid", "active", "icon", "menuorder", "route", "title" },
                values: new object[] { 14, true, "bi-download", 22, "/reports/export", "Exportar reportes" });

            migrationBuilder.InsertData(
                table: "rolmenu",
                columns: new[] { "menu_menuid", "rol_rolid" },
                values: new object[,]
                {
                    { 14, 1 },
                    { 14, 2 }
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DeleteData(
                table: "rolmenu",
                keyColumns: new[] { "menu_menuid", "rol_rolid" },
                keyValues: new object[] { 14, 1 });

            migrationBuilder.DeleteData(
                table: "rolmenu",
                keyColumns: new[] { "menu_menuid", "rol_rolid" },
                keyValues: new object[] { 14, 2 });

            migrationBuilder.DeleteData(
                table: "menu",
                keyColumn: "menuid",
                keyValue: 14);
        }
    }
}
