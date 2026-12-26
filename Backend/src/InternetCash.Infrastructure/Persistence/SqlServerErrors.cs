using Microsoft.Data.SqlClient;

namespace InternetCash.Infrastructure.Persistence;

/// <summary>Clasificación de errores de SQL Server por número (independiente del idioma y la versión del servidor).</summary>
public static class SqlServerErrors
{
    /// <summary>Cannot insert duplicate key row in object with unique index.</summary>
    public const int DuplicateKeyInUniqueIndex = 2601;

    /// <summary>Violation of PRIMARY KEY / UNIQUE constraint.</summary>
    public const int UniqueConstraintViolation = 2627;

    /// <summary>Transaction was deadlocked and has been chosen as the deadlock victim (SQL Server la revirtió entera).</summary>
    public const int DeadlockVictim = 1205;

    public static bool IsUniqueViolation(int number) => number is DuplicateKeyInUniqueIndex or UniqueConstraintViolation;

    /// <summary>True si la excepción (o alguna interna) indica que la transacción fue víctima de un interbloqueo.</summary>
    public static bool IsDeadlock(Exception exception)
    {
        for (var ex = exception; ex is not null; ex = ex.InnerException)
            if (ex is SqlException { Number: DeadlockVictim }) return true;
        return false;
    }

    /// <summary>True si la excepción (o alguna interna) es un <see cref="SqlException"/> de unicidad.</summary>
    public static bool IsUniqueViolation(Exception exception)
    {
        for (var ex = exception; ex is not null; ex = ex.InnerException)
            if (ex is SqlException sql && IsUniqueViolation(sql.Number)) return true;
        return false;
    }
}
