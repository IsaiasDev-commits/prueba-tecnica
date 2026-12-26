using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Clients;
using InternetCash.Application.Dtos.Common;
using InternetCash.Domain;
using InternetCash.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

/// <summary>
/// Historial del cliente: contratos (altas, cambios de servicio y cancelaciones), pagos y anulaciones, y las atenciones
/// que no quedan reflejadas en otro registro. Se arma con una sola consulta UNION ALL y se pagina en SQL.
/// </summary>
public class ClientHistoryAppService
{
    /// <summary>Atenciones propias del historial: las demás (contratación, pago, cambio de servicio, cancelación) ya
    /// aparecen como contrato o pago y se repetirían.</summary>
    private static readonly string[] OwnAttentionTypes = [AttentionTypes.CustomerService, AttentionTypes.PaymentMethodChange];

    private readonly IAppDbContext _db;

    public ClientHistoryAppService(IAppDbContext db) => _db = db;

    public async Task<PagedResult<ClientHistoryEventDto>> HistoryAsync(int clientId, int page = 1, int pageSize = Paging.DefaultPageSize,
        CancellationToken ct = default)
    {
        Paging.EnsureValid(page, pageSize);
        if (!await _db.Clients.AnyAsync(c => c.ClientId == clientId, ct)) throw new NotFoundException("Cliente no encontrado.");
        var users = _db.Users.IgnoreQueryFilters();

        var created = _db.Clients.Where(c => c.ClientId == clientId).Select(c => new ClientHistoryEventDto
        {
            OccurredAt = c.CreationDate,
            Kind = ClientHistoryKinds.ClientCreated,
            ContractId = null,
            PaymentId = null,
            RelatedId = null,
            Amount = null,
            Title = null,
            Detail = null,
            Username = users.Where(u => u.UserId == c.UserCreate).Select(u => u.Username).FirstOrDefault(),
        });
        var contracts = _db.Contracts.Where(k => k.ClientId == clientId).Select(k => new ClientHistoryEventDto
        {
            OccurredAt = k.CreationDate,
            Kind = ClientHistoryKinds.ContractCreated,
            ContractId = k.ContractId,
            PaymentId = null,
            RelatedId = k.PreviousContractId,
            Amount = k.Service!.Price,
            Title = k.Service.ServiceName,
            Detail = k.MethodPayment!.Description,
            Username = users.Where(u => u.UserId == k.UserCreate).Select(u => u.Username).FirstOrDefault(),
        });
        var cancelled = _db.Contracts.Where(k => k.ClientId == clientId && k.StatusId == ContractStatuses.Cancelled).Select(k => new ClientHistoryEventDto
        {
            OccurredAt = k.EndDate,
            Kind = ClientHistoryKinds.ContractCancelled,
            ContractId = k.ContractId,
            PaymentId = null,
            RelatedId = null,
            Amount = null,
            Title = k.Service!.ServiceName,
            Detail = null,
            Username = null,
        });
        // Pagos vigentes y anulados; los borrados lógicos sin anulación (datos anteriores a la anulación con motivo) no se muestran.
        var allPayments = _db.Payments.IgnoreQueryFilters().Where(p => p.ClientId == clientId && (!p.IsDeleted || p.VoidedAt != null));
        var payments = allPayments.Select(p => new ClientHistoryEventDto
        {
            OccurredAt = p.PaymentDate,
            Kind = ClientHistoryKinds.Payment,
            ContractId = p.ContractId,
            PaymentId = p.PaymentId,
            RelatedId = null,
            Amount = p.Amount,
            Title = p.MethodPayment!.Description,
            Detail = p.Reference,
            Username = users.Where(u => u.UserId == p.UserCashierId).Select(u => u.Username).FirstOrDefault(),
        });
        var voids = allPayments.Where(p => p.VoidedAt != null).Select(p => new ClientHistoryEventDto
        {
            OccurredAt = p.VoidedAt!.Value,
            Kind = ClientHistoryKinds.PaymentVoided,
            ContractId = p.ContractId,
            PaymentId = p.PaymentId,
            RelatedId = null,
            Amount = p.Amount,
            Title = null,
            Detail = p.VoidReason,
            Username = users.Where(u => u.UserId == p.VoidedBy).Select(u => u.Username).FirstOrDefault(),
        });
        var attentions = _db.Attentions.Where(a => a.ClientId == clientId && OwnAttentionTypes.Contains(a.AttentionTypeId))
            .Select(a => new ClientHistoryEventDto
            {
                OccurredAt = a.AttentionDate,
                Kind = ClientHistoryKinds.Attention,
                ContractId = null,
                PaymentId = null,
                RelatedId = null,
                Amount = null,
                Title = a.AttentionType!.Description,
                Detail = a.Detail,
                Username = users.Where(u => u.UserId == a.UserCashierId).Select(u => u.Username).FirstOrDefault(),
            });

        // Orden total y estable: fecha, luego tipo y el identificador del hecho.
        return await created.Concat(contracts).Concat(cancelled).Concat(payments).Concat(voids).Concat(attentions)
            .OrderByDescending(e => e.OccurredAt).ThenBy(e => e.Kind).ThenByDescending(e => e.PaymentId).ThenByDescending(e => e.ContractId)
            .ToPageAsync(page, pageSize, ct);
    }
}
