using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Dtos.Imports;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Imports;

/// <summary>Encola cargas masivas y consulta su estado. El procesamiento lo hace <see cref="ImportJobRunner"/> en segundo plano.</summary>
public sealed class ImportAppService(
    IAppDbContext db,
    ICurrentUser current,
    IEnumerable<IImportHandler> handlers,
    ISpreadsheetReader reader,
    IImportFileStore files,
    IImportJobQueue queue,
    IClock clock)
{
    /// <summary>
    /// Valida el archivo (formato, firma, cabeceras) y lo guarda en el almacén temporal. Si el mismo usuario ya cargó
    /// el mismo contenido y ese trabajo no falló, devuelve ese trabajo en lugar de crear otro.
    /// </summary>
    public async Task<EnqueueResult> EnqueueAsync(string kind, Stream content, string fileName, CancellationToken ct = default)
    {
        var handler = handlers.Single(h => h.Kind == kind);
        reader.Validate(content, fileName);
        handler.CheckHeaders(reader.ReadHeaders(content, fileName));

        var stored = await files.SaveAsync(content, Path.GetExtension(fileName).ToLowerInvariant(), ct);
        var existing = await FindSameUploadAsync(kind, stored.Sha256, ct);
        if (existing is not null)
        {
            files.Delete(stored.StoredFileName);
            return new EnqueueResult(await GetAsync(existing.Value, ct), false);
        }

        var job = ImportJob.Queue(kind, Path.GetFileName(fileName), stored.Sha256, stored.Bytes, stored.StoredFileName, current.UserId, clock.UtcNow);
        db.ImportJobs.Add(job);
        db.AuditLogs.Add(AuditLog.Event(AuditActions.ImportQueued, nameof(ImportJob), job.ImportJobId,
            System.Text.Json.JsonSerializer.Serialize(new { kind, job.FileName, job.FileBytes, job.FileSha256 })));
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (UniqueConstraintViolationException)
        {
            // Dos envíos simultáneos del mismo archivo: el índice único deja pasar uno; el otro recibe ese trabajo.
            files.Delete(stored.StoredFileName);
            db.ClearChangeTracker();
            var winner = await FindSameUploadAsync(kind, stored.Sha256, ct);
            if (winner is null) throw;
            return new EnqueueResult(await GetAsync(winner.Value, ct), false);
        }
        queue.SignalJobs();
        return new EnqueueResult(await GetAsync(job.ImportJobId, ct), true);
    }

    public async Task<ImportJobDto> GetAsync(Guid id, CancellationToken ct = default) =>
        await Visible().Where(j => j.ImportJobId == id).Select(ToDto()).FirstOrDefaultAsync(ct)
        ?? throw new NotFoundException("Importación no encontrada.");

    /// <summary>Las del usuario; el administrador ve todas.</summary>
    public Task<PagedResult<ImportJobDto>> ListAsync(string? kind, int page, int pageSize, CancellationToken ct = default)
    {
        var errors = new RuleErrors();
        Paging.Validate(errors, page, pageSize);
        errors.ThrowIfAny();
        var jobs = Visible();
        if (!string.IsNullOrWhiteSpace(kind)) jobs = jobs.Where(j => j.Kind == kind);
        return jobs.OrderByDescending(j => j.CreatedAt).ThenBy(j => j.ImportJobId).Select(ToDto()).ToPageAsync(page, pageSize, ct);
    }

    public async Task<PagedResult<ImportErrorDto>> ErrorsAsync(Guid id, int page, int pageSize, CancellationToken ct = default)
    {
        var errors = new RuleErrors();
        Paging.Validate(errors, page, pageSize);
        errors.ThrowIfAny();
        await GetAsync(id, ct); // existe y es visible
        return await db.ImportJobErrors.AsNoTracking().Where(e => e.ImportJobId == id)
            .OrderBy(e => e.RowNumber).ThenBy(e => e.ImportJobErrorId)
            .Select(e => new ImportErrorDto(e.RowNumber, e.Message)).ToPageAsync(page, pageSize, ct);
    }

    /// <summary>Reporte CSV de errores (fila; mensaje), leído por partes de la base de datos.</summary>
    public async IAsyncEnumerable<string> ErrorsCsvAsync(Guid id, [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct = default)
    {
        await GetAsync(id, ct);
        yield return "fila;error";
        long last = 0;
        while (true)
        {
            var chunk = await db.ImportJobErrors.AsNoTracking()
                .Where(e => e.ImportJobId == id && e.ImportJobErrorId > last)
                .OrderBy(e => e.ImportJobErrorId).Take(1000).ToListAsync(ct);
            if (chunk.Count == 0) yield break;
            foreach (var e in chunk.OrderBy(e => e.RowNumber)) yield return $"{e.RowNumber};{Csv(e.Message)}";
            last = chunk[^1].ImportJobErrorId;
        }
    }

    private Task<Guid?> FindSameUploadAsync(string kind, string sha256, CancellationToken ct) =>
        db.ImportJobs.AsNoTracking()
            .Where(j => j.CreatedBy == current.UserId && j.Kind == kind && j.FileSha256 == sha256 && j.Status != ImportJobStatuses.Failed)
            .Select(j => (Guid?)j.ImportJobId).FirstOrDefaultAsync(ct);

    private IQueryable<ImportJob> Visible() =>
        current.IsInRole(Roles.Admin) ? db.ImportJobs.AsNoTracking() : db.ImportJobs.AsNoTracking().Where(j => j.CreatedBy == current.UserId);

    private System.Linq.Expressions.Expression<Func<ImportJob, ImportJobDto>> ToDto() => j => new ImportJobDto(
        j.ImportJobId, j.Kind, j.Status, j.FileName, j.FileBytes, j.CreatedBy,
        db.Users.IgnoreQueryFilters().Where(u => u.UserId == j.CreatedBy).Select(u => u.Username).FirstOrDefault(),
        j.CreatedAt, j.StartedAt, j.FinishedAt, j.TotalRows, j.ProcessedRows, j.CreatedRows, j.FailedRows, j.FailureReason);

    /// <summary>Escapa para CSV y neutraliza fórmulas (=, +, -, @) al abrirlo en Excel.</summary>
    private static string Csv(string value)
    {
        if (value.Length > 0 && "=+-@".Contains(value[0])) value = "'" + value;
        return value.IndexOfAny([';', '"', '\n', '\r']) >= 0 ? "\"" + value.Replace("\"", "\"\"") + "\"" : value;
    }
}
