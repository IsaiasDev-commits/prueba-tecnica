using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddRefreshTokens : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "refreshtoken",
                columns: table => new
                {
                    refreshtokenid = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    usersession_sessionid = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    tokenhash = table.Column<string>(type: "varchar(64)", unicode: false, maxLength: 64, nullable: false),
                    createdat = table.Column<DateTime>(type: "datetime2", nullable: false),
                    expiresat = table.Column<DateTime>(type: "datetime2", nullable: false),
                    usedat = table.Column<DateTime>(type: "datetime2", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_refreshtoken", x => x.refreshtokenid);
                    table.ForeignKey(
                        name: "FK_refreshtoken_usersession_usersession_sessionid",
                        column: x => x.usersession_sessionid,
                        principalTable: "usersession",
                        principalColumn: "sessionid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_refreshtoken_tokenhash",
                table: "refreshtoken",
                column: "tokenhash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_refreshtoken_usersession_sessionid",
                table: "refreshtoken",
                column: "usersession_sessionid");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "refreshtoken");
        }
    }
}
