using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddImportJobs : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "importjob",
                columns: table => new
                {
                    importjobid = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    kind = table.Column<string>(type: "varchar(20)", unicode: false, maxLength: 20, nullable: false),
                    status = table.Column<string>(type: "varchar(20)", unicode: false, maxLength: 20, nullable: false),
                    filename = table.Column<string>(type: "nvarchar(260)", maxLength: 260, nullable: false),
                    filesha256 = table.Column<string>(type: "varchar(64)", unicode: false, maxLength: 64, nullable: false),
                    filebytes = table.Column<long>(type: "bigint", nullable: false),
                    storedfilename = table.Column<string>(type: "varchar(80)", unicode: false, maxLength: 80, nullable: true),
                    user_createdby = table.Column<int>(type: "int", nullable: false),
                    createdat = table.Column<DateTime>(type: "datetime2", nullable: false),
                    startedat = table.Column<DateTime>(type: "datetime2", nullable: true),
                    heartbeatat = table.Column<DateTime>(type: "datetime2", nullable: true),
                    finishedat = table.Column<DateTime>(type: "datetime2", nullable: true),
                    attempts = table.Column<int>(type: "int", nullable: false),
                    totalrows = table.Column<int>(type: "int", nullable: false),
                    processedrows = table.Column<int>(type: "int", nullable: false),
                    createdrows = table.Column<int>(type: "int", nullable: false),
                    failedrows = table.Column<int>(type: "int", nullable: false),
                    failurereason = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_importjob", x => x.importjobid);
                    table.ForeignKey(
                        name: "FK_importjob_user_user_createdby",
                        column: x => x.user_createdby,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "userinvitation",
                columns: table => new
                {
                    userinvitationid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    user_userid = table.Column<int>(type: "int", nullable: false),
                    status = table.Column<string>(type: "varchar(20)", unicode: false, maxLength: 20, nullable: false),
                    createdat = table.Column<DateTime>(type: "datetime2", nullable: false),
                    nextattemptat = table.Column<DateTime>(type: "datetime2", nullable: true),
                    claimedat = table.Column<DateTime>(type: "datetime2", nullable: true),
                    attempts = table.Column<int>(type: "int", nullable: false),
                    sentat = table.Column<DateTime>(type: "datetime2", nullable: true),
                    lasterror = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_userinvitation", x => x.userinvitationid);
                    table.ForeignKey(
                        name: "FK_userinvitation_user_user_userid",
                        column: x => x.user_userid,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "importjoberror",
                columns: table => new
                {
                    importjoberrorid = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    importjob_importjobid = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    rownumber = table.Column<int>(type: "int", nullable: false),
                    message = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_importjoberror", x => x.importjoberrorid);
                    table.ForeignKey(
                        name: "FK_importjoberror_importjob_importjob_importjobid",
                        column: x => x.importjob_importjobid,
                        principalTable: "importjob",
                        principalColumn: "importjobid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_importjob_status_createdat",
                table: "importjob",
                columns: new[] { "status", "createdat" });

            migrationBuilder.CreateIndex(
                name: "IX_importjob_user_createdby_createdat",
                table: "importjob",
                columns: new[] { "user_createdby", "createdat" });

            migrationBuilder.CreateIndex(
                name: "IX_importjob_user_createdby_kind_filesha256",
                table: "importjob",
                columns: new[] { "user_createdby", "kind", "filesha256" },
                unique: true,
                filter: "[status] <> 'Failed'");

            migrationBuilder.CreateIndex(
                name: "IX_importjoberror_importjob_importjobid_rownumber",
                table: "importjoberror",
                columns: new[] { "importjob_importjobid", "rownumber" });

            migrationBuilder.CreateIndex(
                name: "IX_userinvitation_status_nextattemptat",
                table: "userinvitation",
                columns: new[] { "status", "nextattemptat" });

            migrationBuilder.CreateIndex(
                name: "IX_userinvitation_user_userid",
                table: "userinvitation",
                column: "user_userid");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "importjoberror");

            migrationBuilder.DropTable(
                name: "userinvitation");

            migrationBuilder.DropTable(
                name: "importjob");
        }
    }
}
