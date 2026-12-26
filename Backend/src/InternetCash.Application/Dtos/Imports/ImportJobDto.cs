namespace InternetCash.Application.Dtos.Imports;

public record ImportJobDto(Guid Id, string Kind, string Status, string FileName, long FileBytes, int CreatedBy, string? CreatedByUsername,
    DateTime CreatedAt, DateTime? StartedAt, DateTime? FinishedAt, int TotalRows, int ProcessedRows, int CreatedRows, int FailedRows,
    string? FailureReason);
