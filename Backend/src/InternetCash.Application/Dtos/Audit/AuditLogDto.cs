namespace InternetCash.Application.Dtos.Audit;

public record AuditLogDto(long Id, DateTime OccurredAt, int? UserId, string? Username, string Action, string EntityType,
    string? EntityId, string? Details, string? IpAddress, string? CorrelationId);
