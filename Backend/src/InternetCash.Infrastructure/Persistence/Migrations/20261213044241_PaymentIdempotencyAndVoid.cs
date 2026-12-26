using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PaymentIdempotencyAndVoid : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "idempotencykey",
                table: "payments",
                type: "nvarchar(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<byte[]>(
                name: "requesthash",
                table: "payments",
                type: "binary(32)",
                fixedLength: true,
                maxLength: 32,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "voidedat",
                table: "payments",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "voidedby",
                table: "payments",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "voidreason",
                table: "payments",
                type: "nvarchar(250)",
                maxLength: 250,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_payments_voidedby",
                table: "payments",
                column: "voidedby");

            migrationBuilder.CreateIndex(
                name: "UX_payments_idempotencykey_cashier",
                table: "payments",
                columns: new[] { "idempotencykey", "usercashierid" },
                unique: true,
                filter: "[idempotencykey] IS NOT NULL");

            migrationBuilder.AddForeignKey(
                name: "FK_payments_user_voidedby",
                table: "payments",
                column: "voidedby",
                principalTable: "user",
                principalColumn: "userid",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_payments_user_voidedby",
                table: "payments");

            migrationBuilder.DropIndex(
                name: "IX_payments_voidedby",
                table: "payments");

            migrationBuilder.DropIndex(
                name: "UX_payments_idempotencykey_cashier",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "idempotencykey",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "requesthash",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "voidedat",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "voidedby",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "voidreason",
                table: "payments");
        }
    }
}
