using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddStoredProcedures : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Fuente única: Backend/Database/StoredProcedures.sql (recurso embebido)
            foreach (var batch in StoredProcedureScript.Batches())
                migrationBuilder.Sql(batch);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP FUNCTION IF EXISTS dbo.fn_turns_attended;");
            migrationBuilder.Sql("DROP PROCEDURE IF EXISTS dbo.sp_change_contract_service;");
            migrationBuilder.Sql("DROP PROCEDURE IF EXISTS dbo.sp_create_turn;");
            migrationBuilder.Sql("DROP PROCEDURE IF EXISTS dbo.sp_open_cash_session;");
            migrationBuilder.Sql("DROP PROCEDURE IF EXISTS dbo.sp_assign_user_cash;");
        }
    }
}
