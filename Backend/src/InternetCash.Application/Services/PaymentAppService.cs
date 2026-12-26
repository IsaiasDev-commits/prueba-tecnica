using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Dtos.Payments;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InternetCash.Application.Services;

public partial class PaymentAppService
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly CashOperationGuard _guard;
    private readonly IClock _clock;
    private readonly IReceiptRenderer _receipts;
    private readonly string _companyName;

    public PaymentAppService(IAppDbContext db, ICurrentUser current, CashOperationGuard guard, IClock clock,
        IReceiptRenderer receipts, IOptions<AppOptions> options)
    {
        _db = db;
        _current = current;
        _guard = guard;
        _clock = clock;
        _receipts = receipts;
        _companyName = options.Value.CompanyName;
    }

    /// <summary>Pagos por fecha descendente; <c>includeVoided</c> incluye los anulados (solo administradores).</summary>
    public async Task<PagedResult<PaymentDto>> ListAsync(int? clientId, int? contractId, int page = 1,
        int pageSize = Paging.DefaultPageSize, bool includeVoided = false, CancellationToken ct = default)
    {
        Paging.EnsureValid(page, pageSize);
        var query = _db.Payments.AsNoTracking();
        if (includeVoided)
        {
            if (!_current.IsInRole(Roles.Admin))
                throw new ForbiddenException("Solo un administrador puede consultar pagos anulados.");
            // Activos y anulados; los borrados lógicos sin anulación (datos anteriores a la anulación con motivo) siguen ocultos.
            query = query.IgnoreQueryFilters().Where(p => !p.IsDeleted || p.VoidedAt != null);
        }
        if (clientId is { } c) query = query.Where(p => p.ClientId == c);
        if (contractId is { } k) query = query.Where(p => p.ContractId == k);
        return await query.OrderByDescending(p => p.PaymentDate).ThenByDescending(p => p.PaymentId).ToDto().ToPageAsync(page, pageSize, ct);
    }

    public async Task<PaymentDto> GetAsync(int id, CancellationToken ct = default) =>
        await _db.Payments.Where(p => p.PaymentId == id).ToDto().FirstOrDefaultAsync(ct)
        ?? throw new NotFoundException("Pago no encontrado.");

    /// <summary>Registra el pago de un contrato vigente. Si no se indica monto se usa el precio del servicio.</summary>
    public async Task<PaymentDto> CreateAsync(CreatePaymentRequest request, CancellationToken ct = default) =>
        (await CreateAsync(request, idempotencyKey: null, ct)).Payment;

    /// <summary>
    /// Registra un pago de forma idempotente. Con <paramref name="idempotencyKey"/>, repetir la misma solicitud
    /// (p. ej. un reintento tras perder la respuesta) devuelve el pago ya registrado en lugar de cobrar dos veces;
    /// reutilizar la clave con otro contenido es un conflicto.
    /// </summary>
    /// <remarks>
    /// La clave se comprueba antes de la operación (un reintento llega aunque el turno ya se haya finalizado) y otra
    /// vez dentro del bloqueo de la caja, que serializa los pagos del cajero: dos envíos simultáneos con la misma
    /// clave registran un solo pago. El índice único (cajero, clave) es la última barrera.
    /// </remarks>
    public async Task<PaymentResult> CreateAsync(CreatePaymentRequest request, string? idempotencyKey, CancellationToken ct = default)
    {
        var key = NormalizeKey(idempotencyKey);
        var hash = key is null ? null : RequestHash(request);
        if (key is not null && await FindReplayAsync(key, hash!, ct) is { } replay) return new(replay, true);

        await using var op = await _guard.BeginTurnAsync(request.TurnId, requireInAttention: true, ct);
        if (key is not null && await FindReplayAsync(key, hash!, ct) is { } concurrent) return new(concurrent, true);
        var turn = op.Turn!;
        var contract = await _db.Contracts.Include(c => c.Service).AsNoTracking()
                           .FirstOrDefaultAsync(c => c.ContractId == request.ContractId, ct)
                       ?? throw new NotFoundException("Contrato no encontrado.");
        if (!contract.IsActive)
            throw new BusinessRuleException("Solo se pueden registrar pagos de contratos vigentes.");

        if (!Money.TryCreatePositive(request.Amount ?? contract.Service!.Price, out var amount))
            throw new ValidationException("amount", "El monto debe ser mayor a 0 y menor a 100 000 000.");
        var methodId = request.MethodPaymentId ?? contract.MethodPaymentId;
        if (!await _db.MethodPayments.AnyAsync(m => m.MethodPaymentId == methodId, ct))
            throw new NotFoundException("Forma de pago no encontrada.");
        var reference = request.Reference?.Trim();
        if (reference?.Length > FieldLengths.Payments.Reference)
            throw new ValidationException("reference", $"La referencia no puede superar {FieldLengths.Payments.Reference} caracteres.");

        var payment = new Payment
        {
            PaymentDate = _clock.UtcNow,
            ClientId = contract.ClientId,
            ContractId = contract.ContractId,
            Amount = amount.Amount,
            MethodPaymentId = methodId,
            UserCashierId = _current.UserId,
            CashSessionId = op.CashSessionId,
            Reference = string.IsNullOrEmpty(reference) ? null : reference,
            IdempotencyKey = key,
            RequestHash = hash
        };
        _db.Payments.Add(payment);
        _db.Attentions.Add(_guard.BuildAttention(turn, contract.ClientId, AttentionTypes.Payment,
            $"Pago de {payment.Amount:0.00} del contrato {contract.ContractId}."));
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (UniqueConstraintViolationException) when (key is not null)
        {
            // Solo posible si la misma clave llega por otra caja a la vez: el cliente reintenta y recibe el original.
            throw new ConflictException("Hay otra solicitud con la misma Idempotency-Key en curso. Reintente en unos segundos.");
        }
        await op.CommitAsync(ct);
        return new(await GetAsync(payment.PaymentId, ct), false);
    }

    /// <summary>
    /// Anula un pago (C2, solo administradores) registrando usuario, fecha y motivo. El pago deja de contar en
    /// listados e indicadores, pero se puede consultar con <c>includeVoided</c> y queda en la auditoría.
    /// </summary>
    public async Task<PaymentDto> VoidAsync(int id, VoidPaymentRequest request, CancellationToken ct = default)
    {
        var payment = await _db.Payments.IgnoreQueryFilters().FirstOrDefaultAsync(p => p.PaymentId == id, ct)
                      ?? throw new NotFoundException("Pago no encontrado.");
        payment.Void(_current.UserId, request.Reason, _clock.UtcNow);
        await _db.SaveChangesAsync(ct);
        return await _db.Payments.IgnoreQueryFilters().Where(p => p.PaymentId == id).ToDto().FirstAsync(ct);
    }

    /// <summary>
    /// Comprobante del pago en PDF. Un pago anulado se emite marcado como ANULADO. Cada emisión queda en la auditoría
    /// (las reimpresiones de comprobantes son un dato de control).
    /// </summary>
    public async Task<byte[]> ReceiptAsync(int id, CancellationToken ct = default)
    {
        var p = await _db.Payments.IgnoreQueryFilters().AsNoTracking()
                    .Where(x => x.PaymentId == id && (!x.IsDeleted || x.VoidedAt != null))
                    .Select(x => new
                    {
                        x.PaymentId,
                        x.PaymentDate,
                        x.Client!.Name,
                        x.Client.LastName,
                        x.Client.Identification,
                        x.ContractId,
                        x.Contract!.Service!.ServiceName,
                        x.Contract.Service.SpeedMbps,
                        Method = x.MethodPayment!.Description,
                        x.Reference,
                        x.Amount,
                        Cash = x.CashSession == null ? null : x.CashSession.Cash!.CashDescription,
                        Cashier = _db.Users.IgnoreQueryFilters().Where(u => u.UserId == x.UserCashierId).Select(u => u.FullName).FirstOrDefault(),
                        x.VoidedAt,
                        x.VoidReason,
                    })
                    .FirstOrDefaultAsync(ct)
                ?? throw new NotFoundException("Pago no encontrado.");

        var pdf = _receipts.Render(new PaymentReceipt(
            _companyName, p.PaymentId, _clock.ToLocal(p.PaymentDate), $"{p.Name} {p.LastName}", p.Identification, p.ContractId,
            p.ServiceName, p.SpeedMbps, p.Method, p.Reference, p.Amount, p.Cash, p.Cashier ?? "—", _clock.ToLocal(_clock.UtcNow),
            p.VoidedAt is { } v ? _clock.ToLocal(v) : null, p.VoidReason));
        _db.AuditLogs.Add(AuditLog.Event(AuditActions.ReceiptIssued, nameof(Payment), id,
            System.Text.Json.JsonSerializer.Serialize(new { voided = p.VoidedAt != null })));
        await _db.SaveChangesAsync(ct);
        return pdf;
    }

    private async Task<PaymentDto?> FindReplayAsync(string key, byte[] hash, CancellationToken ct)
    {
        var userId = _current.UserId;
        var prior = await _db.Payments.IgnoreQueryFilters().AsNoTracking()
            .Where(p => p.UserCashierId == userId && p.IdempotencyKey == key)
            .Select(p => new { p.PaymentId, p.RequestHash }).FirstOrDefaultAsync(ct);
        if (prior is null) return null;
        if (prior.RequestHash is null || !CryptographicOperations.FixedTimeEquals(prior.RequestHash, hash))
            throw new IdempotencyConflictException();
        return await _db.Payments.IgnoreQueryFilters().Where(p => p.PaymentId == prior.PaymentId).ToDto().FirstAsync(ct);
    }

    /// <summary>Clave opcional: 1 a 64 caracteres de [A-Za-z0-9_-.:] (un UUID, por ejemplo).</summary>
    private static string? NormalizeKey(string? key)
    {
        if (key is null) return null;
        if (!KeyPattern().IsMatch(key))
            throw new ValidationException("Idempotency-Key",
                $"La clave debe tener entre 1 y {FieldLengths.Payments.IdempotencyKey} caracteres: letras, números, '-', '_', '.' o ':'.");
        return key;
    }

    /// <summary>Huella de lo que define el cobro; el monto se normaliza (10 y 10.00 son la misma solicitud).</summary>
    private static byte[] RequestHash(CreatePaymentRequest r)
    {
        var amount = r.Amount is { } a ? (a / 1.0000000000000000000000000000m).ToString(CultureInfo.InvariantCulture) : "";
        var text = string.Join('\u001f', r.TurnId, r.ContractId, amount, r.MethodPaymentId?.ToString(CultureInfo.InvariantCulture) ?? "",
            r.Reference?.Trim() ?? "");
        return SHA256.HashData(Encoding.UTF8.GetBytes(text));
    }

    [GeneratedRegex(@"^[A-Za-z0-9_\-.:]{1,64}$")]
    private static partial Regex KeyPattern();
}
