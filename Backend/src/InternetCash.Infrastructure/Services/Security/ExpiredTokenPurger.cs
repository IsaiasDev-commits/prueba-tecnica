using InternetCash.Application.Abstractions;
using InternetCash.Domain;
using InternetCash.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InternetCash.Infrastructure.Services.Security;

/// <summary>
/// Borra los tokens de refresco y de recuperación caducados hace más de <see cref="Retention"/>. Sin limpieza, cada
/// renovación de sesión (una cada ~15 min por pestaña) deja una fila para siempre.
/// <para>
/// Un token caducado ya no autentica, haya sido usado o no; conservarlo un día más solo sirve para diagnóstico. La
/// detección de reutilización (ADR 0003) actúa mientras el token está vigente, así que no se pierde. Las sesiones
/// (<c>usersession</c>) se conservan: son el historial de accesos.
/// </para>
/// </summary>
public sealed class ExpiredTokenPurger(AppDbContext db, IOptions<ImportOptions> imports)
{
    public static readonly TimeSpan Retention = TimeSpan.FromDays(1);

    public async Task<(int RefreshTokens, int PasswordResets)> PurgeAsync(DateTime utcNow, CancellationToken ct = default)
    {
        var cutoff = utcNow - Retention;
        var refresh = await db.RefreshTokens.Where(t => t.ExpiresAt < cutoff).ExecuteDeleteAsync(ct);
        var resets = await db.PasswordResets.Where(t => t.ExpiresAt < cutoff).ExecuteDeleteAsync(ct);
        return (refresh, resets);
    }

    /// <summary>
    /// Borra los trabajos de carga masiva terminados (Completed/Failed) hace más de <see cref="ImportOptions.RetentionDays"/>
    /// días, con sus filas rechazadas (la FK es <c>Restrict</c>: primero los errores, en la misma transacción). Los
    /// trabajos en cola o en curso nunca se tocan; su archivo ya se borró al terminar (<c>StoredFileName</c> nulo).
    /// </summary>
    public async Task<(int Jobs, int Errors)> PurgeFinishedImportsAsync(DateTime utcNow, CancellationToken ct = default)
    {
        var days = imports.Value.RetentionDays;
        if (days <= 0) return (0, 0);
        var cutoff = utcNow.AddDays(-days);
        var expired = db.ImportJobs.Where(j =>
            (j.Status == ImportJobStatuses.Completed || j.Status == ImportJobStatuses.Failed) && j.FinishedAt < cutoff);

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var errors = await db.ImportJobErrors.Where(e => expired.Any(j => j.ImportJobId == e.ImportJobId)).ExecuteDeleteAsync(ct);
        var jobs = await expired.ExecuteDeleteAsync(ct);
        await tx.CommitAsync(ct);
        return (jobs, errors);
    }
}
