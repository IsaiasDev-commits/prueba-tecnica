using System.Text.Json;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Dtos.Contracts;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

public class ContractAppService
{
    private const string ConcurrentChangeMessage = "El contrato fue modificado por otro usuario. Actualice e intente nuevamente.";

    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly IStoredProcedures _sp;
    private readonly CashOperationGuard _guard;
    private readonly IClock _clock;

    public ContractAppService(IAppDbContext db, ICurrentUser current, IStoredProcedures sp, CashOperationGuard guard, IClock clock)
    {
        _db = db;
        _current = current;
        _sp = sp;
        _guard = guard;
        _clock = clock;
    }

    public async Task<PagedResult<ContractDto>> ListAsync(int? clientId, string? statusId, int page = 1,
        int pageSize = Paging.DefaultPageSize, CancellationToken ct = default)
    {
        Paging.EnsureValid(page, pageSize);
        var query = _db.Contracts.AsNoTracking();
        if (clientId is { } id) query = query.Where(c => c.ClientId == id);
        if (!string.IsNullOrWhiteSpace(statusId)) query = query.Where(c => c.StatusId == statusId);
        return await query.OrderByDescending(c => c.ContractId).ToDto().ToPageAsync(page, pageSize, ct);
    }

    public async Task<ContractDto> GetAsync(int id, CancellationToken ct = default) =>
        await _db.Contracts.Where(c => c.ContractId == id).ToDto().FirstOrDefaultAsync(ct)
        ?? throw new NotFoundException("Contrato no encontrado.");

    /// <summary>Contratación de un servicio de internet.</summary>
    public async Task<ContractDto> CreateAsync(CreateContractRequest request, CancellationToken ct = default)
    {
        var months = request.TermMonths ?? BusinessLimits.DefaultContractTermMonths;
        Contract.ValidateTerm(months);

        await using var op = await _guard.BeginTurnAsync(request.TurnId, requireInAttention: true, ct);
        var turn = op.Turn!;
        var client = await RequireActiveClientAsync(request.ClientId, ct);
        var service = await _db.Services.AsNoTracking().FirstOrDefaultAsync(s => s.ServiceId == request.ServiceId, ct)
                      ?? throw new NotFoundException("Servicio no encontrado.");
        if (!service.Active) throw new BusinessRuleException("El servicio no está disponible.");
        await RequireMethodAsync(request.MethodPaymentId, ct);

        var contract = Contract.Open(client.ClientId, service.ServiceId, request.MethodPaymentId, months, _current.UserId, _clock.UtcNow);
        _db.Contracts.Add(contract);
        _db.Attentions.Add(_guard.BuildAttention(turn, client.ClientId, AttentionTypes.Hiring,
            $"Contratación del servicio {service.ServiceName} por {months} meses."));
        await _db.SaveChangesAsync(ct);
        await op.CommitAsync(ct);
        return await GetAsync(contract.ContractId, ct);
    }

    /// <summary>
    /// Cambio de servicio: el contrato actual pasa a SUS y se crea uno nuevo en estado REN con la misma fecha fin.
    /// La operación se realiza en el stored procedure sp_change_contract_service.
    /// </summary>
    public async Task<ContractDto> ChangeServiceAsync(int contractId, ChangeServiceRequest request, CancellationToken ct = default)
    {
        await using var op = await _guard.BeginTurnAsync(request.TurnId, requireInAttention: true, ct);
        var turn = op.Turn!;
        var contract = await RequireActiveContractAsync(contractId, ct);
        await RequireActiveClientAsync(contract.ClientId, ct);

        var current = await _db.Services.AsNoTracking().FirstAsync(s => s.ServiceId == contract.ServiceId, ct);
        var target = await _db.Services.AsNoTracking().FirstOrDefaultAsync(s => s.ServiceId == request.NewServiceId, ct)
                     ?? throw new NotFoundException("Servicio no encontrado.");
        if (!target.Active) throw new BusinessRuleException("El servicio no está disponible.");
        if (target.ServiceId == current.ServiceId) throw new BusinessRuleException("El cliente ya tiene contratado ese servicio.");
        if (target.SpeedMbps == current.SpeedMbps)
            throw new BusinessRuleException("El cambio de servicio debe ser a un plan de mayor o menor velocidad.");

        // El SP se ejecuta en la misma transacción que la atención y el bloqueo de la caja.
        var newId = await _sp.ChangeContractServiceAsync(contractId, target.ServiceId, _current.UserId, _clock.UtcNow, ct);
        var direction = target.SpeedMbps > current.SpeedMbps ? "mayor" : "menor";
        _db.AuditLogs.Add(AuditLog.Event(AuditActions.ChangeContractService, nameof(Contract), contractId,
            JsonSerializer.Serialize(new { newContractId = newId, fromServiceId = current.ServiceId, toServiceId = target.ServiceId })));
        _db.Attentions.Add(_guard.BuildAttention(turn, contract.ClientId, AttentionTypes.ServiceChange,
            $"Cambio de servicio {current.ServiceName} ({current.SpeedMbps} Mbps) a {target.ServiceName} ({target.SpeedMbps} Mbps), {direction} velocidad. Contrato {contractId} → {newId}."));
        await _db.SaveChangesAsync(ct);
        await op.CommitAsync(ct);
        return await GetAsync(newId, ct);
    }

    public async Task<ContractDto> ChangePaymentMethodAsync(int contractId, ChangePaymentMethodRequest request, CancellationToken ct = default)
    {
        await using var op = await _guard.BeginTurnAsync(request.TurnId, requireInAttention: true, ct);
        var turn = op.Turn!;
        var contract = await RequireActiveContractAsync(contractId, ct);
        var method = await RequireMethodAsync(request.MethodPaymentId, ct);
        var previousId = contract.MethodPaymentId;
        contract.ChangePaymentMethod(method.MethodPaymentId);
        var previous = await _db.MethodPayments.Where(m => m.MethodPaymentId == previousId)
            .Select(m => m.Description).FirstAsync(ct);
        _db.Attentions.Add(_guard.BuildAttention(turn, contract.ClientId, AttentionTypes.PaymentMethodChange,
            $"Cambio de forma de pago del contrato {contractId}: {previous} → {method.Description}."));
        await _db.SaveConcurrentAsync(ConcurrentChangeMessage, ct);
        await op.CommitAsync(ct);
        return await GetAsync(contractId, ct);
    }

    /// <summary>Cancelación: se actualiza el estado y la fecha fin.</summary>
    public async Task<ContractDto> CancelAsync(int contractId, CancelContractRequest request, CancellationToken ct = default)
    {
        await using var op = await _guard.BeginTurnAsync(request.TurnId, requireInAttention: true, ct);
        var turn = op.Turn!;
        var contract = await RequireActiveContractAsync(contractId, ct);

        contract.Cancel(_clock.UtcNow);
        var reason = string.IsNullOrWhiteSpace(request.Reason) ? string.Empty : $" Motivo: {request.Reason.Trim()}";
        if (reason.Length > FieldLengths.Contracts.CancellationReason) reason = reason[..FieldLengths.Contracts.CancellationReason];
        _db.Attentions.Add(_guard.BuildAttention(turn, contract.ClientId, AttentionTypes.Cancellation,
            $"Cancelación del contrato {contractId}.{reason}"));
        await _db.SaveConcurrentAsync(ConcurrentChangeMessage, ct);
        await op.CommitAsync(ct);
        return await GetAsync(contractId, ct);
    }

    /// <summary>Eliminación lógica (registro erróneo). Solo administradores.</summary>
    public async Task DeleteAsync(int id, CancellationToken ct = default)
    {
        var contract = await _db.Contracts.FirstOrDefaultAsync(c => c.ContractId == id, ct)
                       ?? throw new NotFoundException("Contrato no encontrado.");
        if (await _db.Payments.AnyAsync(p => p.ContractId == id, ct))
            throw new BusinessRuleException("El contrato tiene pagos registrados y no puede eliminarse; cancélelo.");
        contract.IsDeleted = true;
        await _db.SaveConcurrentAsync(ConcurrentChangeMessage, ct);
    }

    private async Task<Contract> RequireActiveContractAsync(int id, CancellationToken ct)
    {
        var contract = await _db.Contracts.FirstOrDefaultAsync(c => c.ContractId == id, ct)
                       ?? throw new NotFoundException("Contrato no encontrado.");
        contract.EnsureActive();
        return contract;
    }

    private async Task<Client> RequireActiveClientAsync(int clientId, CancellationToken ct)
    {
        var client = await _db.Clients.AsNoTracking().FirstOrDefaultAsync(c => c.ClientId == clientId, ct)
                     ?? throw new NotFoundException("Cliente no encontrado.");
        if (!client.Active) throw new BusinessRuleException("El cliente está inactivo.");
        return client;
    }

    private async Task<MethodPayment> RequireMethodAsync(int id, CancellationToken ct) =>
        await _db.MethodPayments.AsNoTracking().FirstOrDefaultAsync(m => m.MethodPaymentId == id, ct)
        ?? throw new NotFoundException("Forma de pago no encontrada.");

}
