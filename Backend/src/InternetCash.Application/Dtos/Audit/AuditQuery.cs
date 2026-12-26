namespace InternetCash.Application.Dtos.Audit;

public record AuditQuery(DateTime? From = null, DateTime? To = null, int? UserId = null, string? Action = null,
    string? EntityType = null, string? EntityId = null, int Page = 1, int PageSize = 20);
