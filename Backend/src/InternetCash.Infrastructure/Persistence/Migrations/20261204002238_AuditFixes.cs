using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AuditFixes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Reaplica el script (CREATE OR ALTER): sp_open_cash_session devuelve a PEN los turnos EAT
            // de las sesiones de caja abandonadas. passwordreset.usedat pasa a ser token de concurrencia (solo modelo).
            foreach (var batch in StoredProcedureScript.Batches())
                migrationBuilder.Sql(batch);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Los procedimientos se definen con CREATE OR ALTER desde el script vigente; no se restaura la versión anterior.
        }
    }
}
