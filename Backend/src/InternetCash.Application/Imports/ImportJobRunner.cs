using InternetCash.Application.Abstractions;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace InternetCash.Application.Imports;

/// <summary>
/// Ejecuta un trabajo ya reservado: cuenta las filas, rechaza el archivo entero si supera el máximo y procesa por lotes.
/// Cada lote (entidades, errores, avance y auditoría) se confirma en una transacción: si el proceso se interrumpe, se
/// reanuda desde el último lote confirmado.
/// </summary>
public sealed class ImportJobRunner(
    IAppDbContext db,
    IEnumerable<IImportHandler> handlers,
    ISpreadsheetReader reader,
    IImportFileStore files,
    IImportJobQueue queue,
    IClock clock,
    IOptions<ImportOptions> options,
    ActorOverride actor,
    ILogger<ImportJobRunner> logger)
{
    private const int UniqueConflictRetries = 3;
    private readonly ImportOptions _options = options.Value;

    public async Task RunAsync(Guid jobId, CancellationToken ct)
    {
        var job = await LoadAsync(jobId, ct);
        if (job.IsFinished) return;
        // Sin petición HTTP: la auditoría de lo que se crea queda a nombre de quien encoló la carga.
        actor.UserId = job.CreatedBy;
        actor.CorrelationId = $"import-{jobId}";
        if (job.Attempts > _options.MaxAttempts)
        {
            await FinishAsync(jobId, j => j.Fail("No se pudo completar la importación tras varios intentos.", clock.UtcNow), ct);
            return;
        }

        var handler = handlers.Single(h => h.Kind == job.Kind);
        try
        {
            await using var file = files.Open(job.StoredFileName!);
            if (job.TotalRows == 0)
            {
                var total = reader.ReadRows(file, job.FileName).Count();
                file.Position = 0;
                if (total == 0) throw new BusinessRuleException("El archivo no contiene filas de datos.");
                // Sin truncamiento: un archivo más grande que el máximo no crea ninguna fila.
                if (total > _options.MaxRows)
                    throw new BusinessRuleException($"El archivo tiene {total:N0} filas; el máximo por carga es {_options.MaxRows:N0}.");
                job.SetTotalRows(total);
                await db.SaveChangesAsync(ct);
            }

            var owner = await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => u.UserId == job.CreatedBy).Select(u => u.RolId).FirstAsync(ct);
            var state = new ImportState(job.CreatedBy, owner, clock.UtcNow);
            var alreadyProcessed = job.ProcessedRows;
            var index = 0;
            var batch = new List<SpreadsheetRow>(_options.BatchSize);
            foreach (var row in reader.ReadRows(file, job.FileName))
            {
                ct.ThrowIfCancellationRequested();
                if (++index <= alreadyProcessed)
                {
                    handler.Remember(row, state); // reanudación: las claves de lo ya procesado siguen contando
                    continue;
                }
                batch.Add(row);
                if (batch.Count < _options.BatchSize) continue;
                await ProcessBatchAsync(jobId, handler, batch, state, ct);
                batch.Clear();
            }
            if (batch.Count > 0) await ProcessBatchAsync(jobId, handler, batch, state, ct);

            await FinishAsync(jobId, j => j.Complete(clock.UtcNow), ct);
        }
        catch (BusinessRuleException ex)
        {
            await FinishAsync(jobId, j => j.Fail(ex.Message, clock.UtcNow), ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw; // apagado: el trabajo queda "en curso" y se retoma desde el último lote confirmado
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Error procesando la importación {JobId}", jobId);
            db.ClearChangeTracker();
            var current = await LoadAsync(jobId, ct);
            if (current.Attempts >= _options.MaxAttempts)
            {
                await FinishAsync(jobId, j => j.Fail("Error interno al procesar la importación. Vuelva a cargar el archivo.", clock.UtcNow), ct);
            }
            else
            {
                current.Requeue();
                await db.SaveChangesAsync(ct);
                queue.SignalJobs();
            }
        }
    }

    private async Task ProcessBatchAsync(Guid jobId, IImportHandler handler, List<SpreadsheetRow> batch, ImportState state, CancellationToken ct)
    {
        for (var attempt = 1; ; attempt++)
        {
            db.ClearChangeTracker();
            state.Now = clock.UtcNow;
            var job = await LoadAsync(jobId, ct);
            await using var tx = await db.BeginTransactionAsync(ct);
            try
            {
                var outcome = await handler.AddBatchAsync(batch, state, ct);
                foreach (var (row, message) in outcome.Errors)
                    db.ImportJobErrors.Add(new ImportJobError { ImportJobId = jobId, RowNumber = row, Message = Truncate(message) });
                job.RecordBatch(batch.Count, outcome.Created, outcome.Errors.Count, state.Now);
                await db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
                foreach (var (type, key) in outcome.NewKeys) state.Seen(type).Add(key);
                if (outcome.Created > 0 && handler.Kind == ImportKinds.Users) queue.SignalInvitations();
                db.ClearChangeTracker();
                return;
            }
            catch (UniqueConstraintViolationException) when (attempt < UniqueConflictRetries)
            {
                // Otro proceso creó la misma clave entre la consulta de duplicados y el INSERT: se repite el lote, que
                // ahora la verá como existente, sin descartar el resto de filas válidas.
                logger.LogInformation("Conflicto de unicidad concurrente en la importación {JobId}; se repite el lote", jobId);
            }
        }
    }

    private async Task FinishAsync(Guid jobId, Action<ImportJob> finish, CancellationToken ct)
    {
        db.ClearChangeTracker();
        var job = await LoadAsync(jobId, ct);
        var stored = job.StoredFileName;
        finish(job);
        db.AuditLogs.Add(AuditLog.Event(job.Status == ImportJobStatuses.Completed ? AuditActions.ImportCompleted : AuditActions.ImportFailed,
            nameof(ImportJob), job.ImportJobId,
            System.Text.Json.JsonSerializer.Serialize(new { job.Kind, job.TotalRows, job.CreatedRows, job.FailedRows, job.FailureReason })));
        await db.SaveChangesAsync(ct);
        files.Delete(stored);
    }

    private Task<ImportJob> LoadAsync(Guid jobId, CancellationToken ct) =>
        db.ImportJobs.FirstAsync(j => j.ImportJobId == jobId, ct);

    private static string Truncate(string message) =>
        message.Length <= FieldLengths.Imports.ErrorMessage ? message : message[..(FieldLengths.Imports.ErrorMessage - 1)] + "…";
}
