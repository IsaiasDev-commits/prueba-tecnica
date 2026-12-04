using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

public class PaymentAppService
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly CashOperationGuard _guard;
    private readonly IClock _clock;

    public PaymentAppService(IAppDbContext db, ICurrentUser current, CashOperationGuard guard, IClock clock)
    {
        _db = db;
        _current = current;
        _guard = guard;
        _clock = clock;
    }

    public async Task<IReadOnlyList<PaymentDto>> ListAsync(int? clientId, int? contractId, CancellationToken ct = default)
    {
        var query = _db.Payments.AsNoTracking();
        if (clientId is { } c) query = query.Where(p => p.ClientId == c);
        if (contractId is { } k) query = query.Where(p => p.ContractId == k);
        return await query.OrderByDescending(p => p.PaymentDate).ToDto().ToListAsync(ct);
    }

    public async Task<PaymentDto> GetAsync(int id, CancellationToken ct = default) =>
        await _db.Payments.Where(p => p.PaymentId == id).ToDto().FirstOrDefaultAsync(ct)
        ?? throw new NotFoundException("Pago no encontrado.");

    /// <summary>Registra el pago de un contrato vigente. Si no se indica monto se usa el precio del servicio.</summary>
    public async Task<PaymentDto> CreateAsync(CreatePaymentRequest request, CancellationToken ct = default)
    {
        await using var op = await _guard.BeginTurnAsync(request.TurnId, requireInAttention: true, ct);
        var turn = op.Turn!;
        var contract = await _db.Contracts.Include(c => c.Service).AsNoTracking()
                           .FirstOrDefaultAsync(c => c.ContractId == request.ContractId, ct)
                       ?? throw new NotFoundException("Contrato no encontrado.");
        if (!ContractStatuses.ActiveStatuses.Contains(contract.StatusId))
            throw new BusinessRuleException("Solo se pueden registrar pagos de contratos vigentes.");

        // Se valida el monto ya redondeado a 2 decimales (el que se almacena): 0.001 no puede registrarse como 0.00.
        var amount = decimal.Round(request.Amount ?? contract.Service!.Price, 2);
        if (amount <= 0 || amount > 99_999_999m)
            throw new ValidationException("amount", "El monto debe ser mayor a 0 y menor a 100 000 000.");
        var methodId = request.MethodPaymentId ?? contract.MethodPaymentId;
        if (!await _db.MethodPayments.AnyAsync(m => m.MethodPaymentId == methodId, ct))
            throw new NotFoundException("Forma de pago no encontrada.");
        var reference = request.Reference?.Trim();
        if (reference?.Length > 100) throw new ValidationException("reference", "La referencia no puede superar 100 caracteres.");

        var payment = new Payment
        {
            PaymentDate = _clock.UtcNow,
            ClientId = contract.ClientId,
            ContractId = contract.ContractId,
            Amount = amount,
            MethodPaymentId = methodId,
            UserCashierId = _current.UserId,
            Reference = string.IsNullOrEmpty(reference) ? null : reference
        };
        _db.Payments.Add(payment);
        _db.Attentions.Add(_guard.BuildAttention(turn, contract.ClientId, AttentionTypes.Payment,
            $"Pago de {payment.Amount:0.00} del contrato {contract.ContractId}."));
        await _db.SaveChangesAsync(ct);
        await op.CommitAsync(ct);
        return await GetAsync(payment.PaymentId, ct);
    }

    /// <summary>Anulación lógica de un pago (solo administradores).</summary>
    public async Task DeleteAsync(int id, CancellationToken ct = default)
    {
        var payment = await _db.Payments.FirstOrDefaultAsync(p => p.PaymentId == id, ct)
                      ?? throw new NotFoundException("Pago no encontrado.");
        payment.IsDeleted = true;
        await _db.SaveChangesAsync(ct);
    }
}

public class AttentionAppService
{
    private readonly IAppDbContext _db;
    private readonly CashOperationGuard _guard;

    public AttentionAppService(IAppDbContext db, CashOperationGuard guard)
    {
        _db = db;
        _guard = guard;
    }

    public async Task<IReadOnlyList<AttentionDto>> ListAsync(int? turnId, int? clientId, CancellationToken ct = default)
    {
        var query = _db.Attentions.AsNoTracking();
        if (turnId is { } t) query = query.Where(a => a.TurnId == t);
        if (clientId is { } c) query = query.Where(a => a.ClientId == c);
        return await query.OrderByDescending(a => a.AttentionDate).ToDto().ToListAsync(ct);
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
        if (detail.Length > 500) throw new ValidationException("detail", "El detalle no puede superar 500 caracteres.");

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
