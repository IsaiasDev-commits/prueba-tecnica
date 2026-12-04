using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos;
using InternetCash.Domain;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

public class TurnAppService
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly IStoredProcedures _sp;
    private readonly CashOperationGuard _guard;
    private readonly IClock _clock;

    public TurnAppService(IAppDbContext db, ICurrentUser current, IStoredProcedures sp, CashOperationGuard guard, IClock clock)
    {
        _db = db;
        _current = current;
        _sp = sp;
        _guard = guard;
        _clock = clock;
    }

    public async Task<IReadOnlyList<TurnDto>> ListAsync(TurnFilter filter, CancellationToken ct = default)
    {
        var query = _db.Turns.AsNoTracking();
        if (filter.CashId is { } cashId) query = query.Where(t => t.CashId == cashId);
        if (filter.Date is { } date) query = query.Where(t => t.TurnDate == date);
        if (!string.IsNullOrWhiteSpace(filter.StatusId)) query = query.Where(t => t.StatusId == filter.StatusId);
        if (filter.OnlyMine && _current.IsInRole(Roles.Manager)) query = query.Where(t => t.UserGestorId == _current.UserId);
        if (_current.IsInRole(Roles.Cashier))
        {
            // El cajero solo ve turnos de sus cajas asignadas
            query = query.Where(t => _db.UserCashes.Any(uc => uc.CashId == t.CashId && uc.UserId == _current.UserId));
        }
        return await query.OrderByDescending(t => t.TurnDate).ThenBy(t => t.TurnId).ToDto().ToListAsync(ct);
    }

    public async Task<TurnDto> GetAsync(int id, CancellationToken ct = default)
    {
        var query = _db.Turns.Where(t => t.TurnId == id);
        // Igual que en el listado: el cajero solo accede a turnos de sus cajas asignadas.
        if (_current.IsInRole(Roles.Cashier))
            query = query.Where(t => _db.UserCashes.Any(uc => uc.CashId == t.CashId && uc.UserId == _current.UserId));
        return await query.ToDto().FirstOrDefaultAsync(ct) ?? throw new NotFoundException("Turno no encontrado.");
    }

    /// <summary>Cola del día de la caja abierta por el cajero.</summary>
    public async Task<IReadOnlyList<TurnDto>> QueueAsync(int cashId, CancellationToken ct = default)
    {
        await using var op = await _guard.BeginAsync(cashId, ct);
        var today = _clock.Today;
        var queue = await _db.Turns.Where(t => t.CashId == cashId && t.TurnDate == today &&
                                               (t.StatusId == TurnStatuses.Pending || t.StatusId == TurnStatuses.InAttention))
            .OrderBy(t => t.TurnId).ToDto().ToListAsync(ct);
        await op.CommitAsync(ct);
        return queue;
    }

    /// <summary>El gestor asigna un turno a una caja. El código se genera en el SP según el tipo de atención.</summary>
    public async Task<TurnDto> CreateAsync(CreateTurnRequest request, CancellationToken ct = default)
    {
        var errors = new RuleErrors();
        if (!TurnRules.IsValidPrefix(request.AttentionTypeId)) errors.Add("attentionTypeId", "Tipo de atención inválido.");
        errors.ThrowIfAny();

        var cash = await _db.Cashes.AsNoTracking().FirstOrDefaultAsync(c => c.CashId == request.CashId, ct)
                   ?? throw new NotFoundException("Caja no encontrada.");
        if (!cash.Active) throw new BusinessRuleException("La caja está inactiva.");
        if (!await _db.UserCashes.AnyAsync(uc => uc.CashId == request.CashId, ct))
            throw new BusinessRuleException("La caja no tiene cajeros asignados.");
        if (!await _db.AttentionTypes.AnyAsync(a => a.AttentionTypeId == request.AttentionTypeId, ct))
            throw new NotFoundException("Tipo de atención no encontrado.");

        var turnId = await _sp.CreateTurnAsync(request.CashId, request.AttentionTypeId, _current.UserId, _clock.Today, _clock.UtcNow, ct);
        return await GetAsync(turnId, ct);
    }

    /// <summary>Reasigna un turno pendiente a otra caja.</summary>
    public async Task<TurnDto> UpdateAsync(int id, UpdateTurnRequest request, CancellationToken ct = default)
    {
        var turn = await _db.Turns.FirstOrDefaultAsync(t => t.TurnId == id, ct) ?? throw new NotFoundException("Turno no encontrado.");
        if (turn.StatusId != TurnStatuses.Pending) throw new BusinessRuleException("Solo se pueden modificar turnos pendientes.");
        var cash = await _db.Cashes.AsNoTracking().FirstOrDefaultAsync(c => c.CashId == request.CashId, ct)
                   ?? throw new NotFoundException("Caja no encontrada.");
        if (!cash.Active) throw new BusinessRuleException("La caja está inactiva.");
        // Misma regla que al crear: un turno solo puede quedar en una caja con cajeros que lo atiendan.
        if (!await _db.UserCashes.AnyAsync(uc => uc.CashId == request.CashId, ct))
            throw new BusinessRuleException("La caja no tiene cajeros asignados.");
        turn.CashId = request.CashId;
        await SaveConcurrentAsync(ct);
        return await GetAsync(id, ct);
    }

    /// <summary>Eliminación lógica (solo turnos pendientes).</summary>
    public async Task DeleteAsync(int id, CancellationToken ct = default)
    {
        var turn = await _db.Turns.FirstOrDefaultAsync(t => t.TurnId == id, ct) ?? throw new NotFoundException("Turno no encontrado.");
        if (turn.StatusId != TurnStatuses.Pending) throw new BusinessRuleException("Solo se pueden eliminar turnos pendientes.");
        turn.IsDeleted = true;
        turn.StatusId = TurnStatuses.Cancelled;
        await SaveConcurrentAsync(ct);
    }

    /// <summary>El cajero llama el turno para atenderlo.</summary>
    public async Task<TurnDto> CallAsync(int id, CancellationToken ct = default)
    {
        // La sesión de caja queda bloqueada: dos llamadas concurrentes del mismo cajero se serializan.
        await using var op = await _guard.BeginTurnAsync(id, requireInAttention: false, ct);
        var turn = op.Turn!;
        if (turn.StatusId != TurnStatuses.Pending) throw new BusinessRuleException("El turno ya fue llamado o finalizado.");
        if (await _db.Turns.AnyAsync(t => t.UserCashierId == _current.UserId && t.StatusId == TurnStatuses.InAttention, ct))
            throw new BusinessRuleException("Ya tiene un turno en atención. Finalícelo antes de llamar otro.");

        turn.StatusId = TurnStatuses.InAttention;
        turn.UserCashierId = _current.UserId;
        turn.CalledAt = _clock.UtcNow;
        await SaveConcurrentAsync(ct);
        await op.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<TurnDto> FinishAsync(int id, CancellationToken ct = default)
    {
        await using var op = await _guard.BeginTurnAsync(id, requireInAttention: true, ct);
        op.Turn!.StatusId = TurnStatuses.Attended;
        op.Turn.AttendedAt = _clock.UtcNow;
        await SaveConcurrentAsync(ct);
        await op.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    /// <summary>Anula un turno (cliente no se presentó).</summary>
    public async Task<TurnDto> CancelAsync(int id, CancellationToken ct = default)
    {
        // El cajero opera con la caja bloqueada; gestor/administrador no usan sesión de caja (protegidos por rowversion).
        await using var op = _current.IsInRole(Roles.Cashier)
            ? await _guard.BeginTurnAsync(id, requireInAttention: false, ct)
            : null;
        var turn = op?.Turn ?? await _db.Turns.FirstOrDefaultAsync(t => t.TurnId == id, ct) ?? throw new NotFoundException("Turno no encontrado.");
        if (turn.StatusId is TurnStatuses.Attended or TurnStatuses.Cancelled)
            throw new BusinessRuleException("El turno ya fue finalizado.");
        if (op is not null)
        {
            if (turn.StatusId == TurnStatuses.InAttention && turn.UserCashierId != _current.UserId)
                throw new BusinessRuleException("El turno está siendo atendido por otro cajero.");
            turn.UserCashierId ??= _current.UserId;
        }
        else if (turn.StatusId != TurnStatuses.Pending)
        {
            // Gestor/administrador no tienen la caja: un turno en atención solo lo puede anular el cajero que lo atiende.
            throw new BusinessRuleException("El turno está siendo atendido por un cajero; solo él puede anularlo.");
        }
        turn.StatusId = TurnStatuses.Cancelled;
        await SaveConcurrentAsync(ct);
        if (op is not null) await op.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    private async Task SaveConcurrentAsync(CancellationToken ct)
    {
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new ConflictException("El turno fue modificado por otro usuario. Actualice e intente nuevamente.");
        }
    }
}
