using InternetCash.Application.Abstractions;
using InternetCash.Domain;
using InternetCash.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Infrastructure.Imports;

/// <summary>
/// Reclamo atómico sobre SQL Server: <c>UPDLOCK, READPAST</c> hace que varias instancias o hilos se repartan los trabajos
/// sin bloquearse ni tomar el mismo.
/// </summary>
public sealed class ImportJobQueue(AppDbContext db, ImportSignals signals) : IImportJobQueue
{
    public async Task<Guid?> ClaimNextJobAsync(DateTime now, DateTime staleBefore, CancellationToken ct)
    {
        var claimed = await db.Database.SqlQuery<Guid>($"""
            WITH next AS (
                SELECT TOP (1) * FROM dbo.importjob WITH (UPDLOCK, READPAST, ROWLOCK)
                WHERE status = {ImportJobStatuses.Queued}
                   OR (status = {ImportJobStatuses.Running} AND heartbeatat < {staleBefore})
                ORDER BY createdat)
            UPDATE next SET status = {ImportJobStatuses.Running}, startedat = COALESCE(startedat, {now}),
                            heartbeatat = {now}, attempts = attempts + 1
            OUTPUT inserted.importjobid AS [Value];
            """).ToListAsync(ct);
        return claimed.Count == 0 ? null : claimed[0];
    }

    public async Task<IReadOnlyList<int>> ClaimInvitationsAsync(int max, DateTime now, DateTime claimExpiredBefore, CancellationToken ct) =>
        await db.Database.SqlQuery<int>($"""
            WITH next AS (
                SELECT TOP ({max}) * FROM dbo.userinvitation WITH (UPDLOCK, READPAST, ROWLOCK)
                WHERE status = {InvitationStatuses.Pending}
                  AND (nextattemptat IS NULL OR nextattemptat <= {now})
                  AND (claimedat IS NULL OR claimedat < {claimExpiredBefore})
                ORDER BY userinvitationid)
            UPDATE next SET claimedat = {now}
            OUTPUT inserted.userinvitationid AS [Value];
            """).ToListAsync(ct);

    public void SignalJobs() => Release(signals.Jobs);
    public void SignalInvitations() => Release(signals.Invitations);

    private static void Release(SemaphoreSlim signal)
    {
        if (signal.CurrentCount == 0) signal.Release();
    }
}
