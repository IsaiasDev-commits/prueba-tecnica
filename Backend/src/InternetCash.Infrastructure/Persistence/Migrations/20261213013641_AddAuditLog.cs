using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddAuditLog : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "auditlog",
                columns: table => new
                {
                    auditlogid = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    occurredat = table.Column<DateTime>(type: "datetime2", nullable: false),
                    userid = table.Column<int>(type: "int", nullable: true),
                    action = table.Column<string>(type: "nvarchar(60)", maxLength: 60, nullable: false),
                    entitytype = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    entityid = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: true),
                    details = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: true),
                    ipaddress = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    correlationid = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_auditlog", x => x.auditlogid);
                });

            migrationBuilder.CreateIndex(
                name: "IX_auditlog_entitytype_entityid",
                table: "auditlog",
                columns: new[] { "entitytype", "entityid" });

            migrationBuilder.CreateIndex(
                name: "IX_auditlog_occurredat",
                table: "auditlog",
                column: "occurredat");

            migrationBuilder.CreateIndex(
                name: "IX_auditlog_userid_occurredat",
                table: "auditlog",
                columns: new[] { "userid", "occurredat" });

            // Registro de solo inserción: cualquier UPDATE o DELETE falla y se deshace su transacción.
            migrationBuilder.Sql("""
                CREATE TRIGGER dbo.tr_auditlog_append_only ON dbo.auditlog
                INSTEAD OF UPDATE, DELETE
                AS
                BEGIN
                    SET NOCOUNT ON;
                    THROW 51000, 'auditlog es de solo inserción.', 1;
                END
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP TRIGGER IF EXISTS dbo.tr_auditlog_append_only;");

            migrationBuilder.DropTable(
                name: "auditlog");
        }
    }
}
