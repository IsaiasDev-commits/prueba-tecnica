using InternetCash.Domain.Exceptions;

namespace InternetCash.Domain.Entities;

/// <summary>
/// Carga masiva procesada en segundo plano. <see cref="ProcessedRows"/> es el punto de reanudación: cada lote se
/// confirma junto con su avance, así que tras un reinicio se continúa sin repetir filas.
/// </summary>
public class ImportJob
{
    public Guid ImportJobId { get; set; }
    public string Kind { get; set; } = string.Empty;
    public string Status { get; set; } = ImportJobStatuses.Queued;
    public string FileName { get; set; } = string.Empty;
    /// <summary>SHA-256 del contenido: misma carga del mismo usuario = mismo trabajo (idempotencia).</summary>
    public string FileSha256 { get; set; } = string.Empty;
    public long FileBytes { get; set; }
    /// <summary>Nombre del archivo en el almacén temporal; null cuando ya se eliminó.</summary>
    public string? StoredFileName { get; set; }
    public int CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? StartedAt { get; set; }
    public DateTime? HeartbeatAt { get; set; }
    public DateTime? FinishedAt { get; set; }
    public int Attempts { get; set; }
    public int TotalRows { get; set; }
    public int ProcessedRows { get; set; }
    public int CreatedRows { get; set; }
    public int FailedRows { get; set; }
    public string? FailureReason { get; set; }

    public bool IsFinished => Status is ImportJobStatuses.Completed or ImportJobStatuses.Failed;

    public static ImportJob Queue(string kind, string fileName, string sha256, long bytes, string storedFileName, int createdBy, DateTime now) => new()
    {
        ImportJobId = Guid.NewGuid(),
        Kind = kind,
        FileName = fileName,
        FileSha256 = sha256,
        FileBytes = bytes,
        StoredFileName = storedFileName,
        CreatedBy = createdBy,
        CreatedAt = now,
    };

    public void SetTotalRows(int total) => TotalRows = total;

    /// <summary>Avance de un lote confirmado.</summary>
    public void RecordBatch(int rows, int created, int failed, DateTime now)
    {
        if (Status != ImportJobStatuses.Running) throw new BusinessRuleException("La importación no está en curso.");
        ProcessedRows += rows;
        CreatedRows += created;
        FailedRows += failed;
        HeartbeatAt = now;
    }

    public void Complete(DateTime now)
    {
        Status = ImportJobStatuses.Completed;
        FinishedAt = now;
        StoredFileName = null;
    }

    public void Fail(string reason, DateTime now)
    {
        Status = ImportJobStatuses.Failed;
        FailureReason = reason;
        FinishedAt = now;
        StoredFileName = null;
    }

    /// <summary>Error transitorio: vuelve a la cola para otro intento (conserva el avance confirmado).</summary>
    public void Requeue() => Status = ImportJobStatuses.Queued;
}
