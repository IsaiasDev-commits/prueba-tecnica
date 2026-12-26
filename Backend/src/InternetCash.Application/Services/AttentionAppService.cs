using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Attentions;
using InternetCash.Application.Dtos.Common;
using InternetCash.Domain;
using InternetCash.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

public class AttentionAppService
{
    private readonly IAppDbContext _db;
    private readonly CashOperationGuard _guard;

    public AttentionAppService(IAppDbContext db, CashOperationGuard guard)
    {
        _db = db;
        _guard = guard;
    }

    public async Task<PagedResult<AttentionDto>> ListAsync(int? turnId, int? clientId, int page = 1,
        int pageSize = Paging.DefaultPageSize, CancellationToken ct = default)
    {
        Paging.EnsureValid(page, pageSize);
        var query = _db.Attentions.AsNoTracking();
        if (turnId is { } t) query = query.Where(a => a.TurnId == t);
        if (clientId is { } c) query = query.Where(a => a.ClientId == c);
        return await query.OrderByDescending(a => a.AttentionDate).ThenByDescending(a => a.AttentionId).ToDto().ToPageAsync(page, pageSize, ct);
    }

    public async Task<AttentionDto> GetAsync(int id, CancellationToken ct = default) =>
        await _db.Attentions.Where(a => a.AttentionId == id).ToDto().FirstOrDefaultAsync(ct)
        ?? throw new NotFoundException("Atención no encontrada.");

    /// <summary>Registra una atención general al cliente (consultas, registro de datos, etc.).</summary>
    public async Task<AttentionDto> CreateAsync(CreateAttentionRequest request, CancellationToken ct = default)
    {
        await using var op = await _guard.BeginTurnAsync(request.TurnId, requireInAttention: true, ct);
        var turn = op.Turn!;
        if (!await _db.Clients.AnyAsync(c => c.ClientId == request.ClientId, ct))
            throw new NotFoundException("Cliente no encontrado.");
        var detail = request.Detail?.Trim();
        if (string.IsNullOrEmpty(detail)) throw new ValidationException("detail", "El detalle es obligatorio.");
        if (detail.Length > FieldLengths.Turns.AttentionDetail)
            throw new ValidationException("detail", $"El detalle no puede superar {FieldLengths.Turns.AttentionDetail} caracteres.");

        var attention = _guard.BuildAttention(turn, request.ClientId, AttentionTypes.CustomerService, detail);
        _db.Attentions.Add(attention);
        await _db.SaveChangesAsync(ct);
        await op.CommitAsync(ct);
        return await GetAsync(attention.AttentionId, ct);
    }

    public async Task DeleteAsync(int id, CancellationToken ct = default)
    {
        var attention = await _db.Attentions.FirstOrDefaultAsync(a => a.AttentionId == id, ct)
                        ?? throw new NotFoundException("Atención no encontrada.");
        attention.IsDeleted = true;
        await _db.SaveChangesAsync(ct);
    }
}
