namespace InternetCash.Application.Abstractions;

/// <summary>Procedimientos almacenados y funciones de SQL Server.</summary>
public interface IStoredProcedures
{
    Task AssignUserToCashAsync(int cashId, int userId, int assignedBy, CancellationToken ct = default);
    Task<int> OpenCashSessionAsync(int cashId, int userId, int staleMinutes, CancellationToken ct = default);
    Task<int> CreateTurnAsync(int cashId, string attentionTypeId, int gestorId, DateOnly turnDate, DateTime createdAt, CancellationToken ct = default);
    Task<int> ChangeContractServiceAsync(int contractId, int newServiceId, int userId, DateTime changeDate, CancellationToken ct = default);
    Task<int> TurnsAttendedAsync(int userId, string roleName, DateTime fromUtc, DateTime toUtc, CancellationToken ct = default);

    /// <summary>
    /// Verifica y bloquea (bloqueo exclusivo de fila hasta el fin de la transacción actual) la sesión de caja abierta
    /// del usuario, registrando actividad. Devuelve el identificador de la sesión, o null si el usuario no tiene abierta
    /// la caja. Serializa las operaciones concurrentes sobre la caja y los cierres de sesión.
    /// </summary>
    Task<int?> LockCashSessionAsync(int cashId, int userId, DateTime now, CancellationToken ct = default);

    /// <summary>Bloqueo exclusivo de la fila del usuario hasta el fin de la transacción actual (serializa sus inicios de sesión).</summary>
    Task LockUserAsync(int userId, CancellationToken ct = default);
}
