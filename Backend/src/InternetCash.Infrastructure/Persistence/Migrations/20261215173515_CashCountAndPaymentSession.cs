using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class CashCountAndPaymentSession : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "cashsession_cashsessionid",
                table: "payments",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "closenote",
                table: "cashsession",
                type: "nvarchar(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "declaredcash",
                table: "cashsession",
                type: "decimal(10,2)",
                precision: 10,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "expectedcash",
                table: "cashsession",
                type: "decimal(10,2)",
                precision: 10,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "openingamount",
                table: "cashsession",
                type: "decimal(10,2)",
                precision: 10,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.InsertData(
                table: "menu",
                columns: new[] { "menuid", "active", "icon", "menuorder", "route", "title" },
                values: new object[] { 12, true, "bi-calculator", 20, "/reports/cash-sessions", "Arqueos de caja" });

            migrationBuilder.InsertData(
                table: "rolmenu",
                columns: new[] { "menu_menuid", "rol_rolid" },
                values: new object[,]
                {
                    { 12, 1 },
                    { 12, 2 }
                });

            migrationBuilder.CreateIndex(
                name: "IX_payments_cashsession_cashsessionid",
                table: "payments",
                column: "cashsession_cashsessionid")
                .Annotation("SqlServer:Include", new[] { "methodpayment_methodpaymentid", "amount", "isdeleted" });

            migrationBuilder.CreateIndex(
                name: "IX_cashsession_startdate",
                table: "cashsession",
                column: "startdate");

            migrationBuilder.AddForeignKey(
                name: "FK_payments_cashsession_cashsession_cashsessionid",
                table: "payments",
                column: "cashsession_cashsessionid",
                principalTable: "cashsession",
                principalColumn: "cashsessionid",
                onDelete: ReferentialAction.Restrict);

            // Pagos anteriores: se asocian a la sesión de caja del mismo cajero que estaba abierta en el momento del
            // cobro. Un cajero solo puede tener una sesión abierta (UX_cashsession_open_user), así que la coincidencia
            // es única; los pagos sin sesión que los cubra quedan en NULL («sin caja» en los reportes).
            migrationBuilder.Sql("""
                UPDATE p
                   SET p.cashsession_cashsessionid = s.cashsessionid
                  FROM dbo.payments p
                 CROSS APPLY (SELECT TOP (1) cs.cashsessionid
                                FROM dbo.cashsession cs
                               WHERE cs.user_userid = p.usercashierid
                                 AND cs.startdate <= p.paymentdate
                                 AND (cs.enddate IS NULL OR cs.enddate >= p.paymentdate)
                               ORDER BY cs.startdate DESC) s
                 WHERE p.cashsession_cashsessionid IS NULL;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_payments_cashsession_cashsession_cashsessionid",
                table: "payments");

            migrationBuilder.DropIndex(
                name: "IX_payments_cashsession_cashsessionid",
                table: "payments");

            migrationBuilder.DropIndex(
                name: "IX_cashsession_startdate",
                table: "cashsession");

            migrationBuilder.DeleteData(
                table: "rolmenu",
                keyColumns: new[] { "menu_menuid", "rol_rolid" },
                keyValues: new object[] { 12, 1 });

            migrationBuilder.DeleteData(
                table: "rolmenu",
                keyColumns: new[] { "menu_menuid", "rol_rolid" },
                keyValues: new object[] { 12, 2 });

            migrationBuilder.DeleteData(
                table: "menu",
                keyColumn: "menuid",
                keyValue: 12);

            migrationBuilder.DropColumn(
                name: "cashsession_cashsessionid",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "closenote",
                table: "cashsession");

            migrationBuilder.DropColumn(
                name: "declaredcash",
                table: "cashsession");

            migrationBuilder.DropColumn(
                name: "expectedcash",
                table: "cashsession");

            migrationBuilder.DropColumn(
                name: "openingamount",
                table: "cashsession");
        }
    }
}
