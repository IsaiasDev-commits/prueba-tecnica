namespace InternetCash.Application.Abstractions;

/// <summary>Cola persistente de importaciones e invitaciones sobre SQL Server (reclamo con UPDLOCK, READPAST).</summary>
public interface IImportJobQueue
{
    /// <summary>Reserva el siguiente trabajo en cola o abandonado; null si no hay ninguno.</summary>
    Task<Guid?> ClaimNextJobAsync(DateTime now, DateTime staleBefore, CancellationToken ct);

    /// <summary>Reserva hasta <paramref name="max"/> invitaciones listas para enviar.</summary>
    Task<IReadOnlyList<int>> ClaimInvitationsAsync(int max, DateTime now, DateTime claimExpiredBefore, CancellationToken ct);

    /// <summary>Despierta a los procesadores sin esperar al siguiente sondeo.</summary>
    void SignalJobs();
    void SignalInvitations();
}
