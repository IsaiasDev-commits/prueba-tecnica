using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Audit;
using InternetCash.Application.Dtos.Common;
using InternetCash.Domain.Rules;

namespace InternetCash.Application.Services;

/// <summary>Consulta de la auditoría (solo lectura; el registro lo escribe la persistencia).</summary>
public class AuditAppService
{
    private readonly IAppDbContext _db;

    public AuditAppService(IAppDbContext db) => _db = db;

    public Task<PagedResult<AuditLogDto>> SearchAsync(AuditQuery query, CancellationToken ct = default)
    {
        var errors = new RuleErrors();
        Paging.Validate(errors, query.Page, query.PageSize);
        if (query.From > query.To) errors.Add("from", "La fecha inicial no puede ser posterior a la final.");
        errors.ThrowIfAny();

        var logs = _db.AuditLogs.AsQueryable();
        if (query.From is { } from) logs = logs.Where(l => l.OccurredAt >= from);
        if (query.To is { } to) logs = logs.Where(l => l.OccurredAt < to);
        if (query.UserId is { } userId) logs = logs.Where(l => l.UserId == userId);
        if (!string.IsNullOrWhiteSpace(query.Action)) logs = logs.Where(l => l.Action == query.Action.Trim());
        if (!string.IsNullOrWhiteSpace(query.EntityType)) logs = logs.Where(l => l.EntityType == query.EntityType.Trim());
        if (!string.IsNullOrWhiteSpace(query.EntityId)) logs = logs.Where(l => l.EntityId == query.EntityId.Trim());

        return logs
            .OrderByDescending(l => l.AuditLogId)
            .Select(l => new AuditLogDto(l.AuditLogId, l.OccurredAt, l.UserId,
                _db.Users.Where(u => u.UserId == l.UserId).Select(u => u.Username).FirstOrDefault(),
                l.Action, l.EntityType, l.EntityId, l.Details, l.IpAddress, l.CorrelationId))
            .ToPageAsync(query.Page, query.PageSize, ct);
    }
}
