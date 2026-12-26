using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Dtos.Payments;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/payments")]
[Authorize]
public class PaymentsController : ControllerBase
{
    private readonly PaymentAppService _payments;

    public PaymentsController(PaymentAppService payments) => _payments = payments;

    // Pagos con nombre del cliente: mismo criterio que /api/clients.
    [HttpGet]
    [Authorize(Roles = Roles.CashierOrAdmin)]
    // includeVoided: solo administradores (403 para el cajero).
    public Task<PagedResult<PaymentDto>> List([FromQuery] int? clientId, [FromQuery] int? contractId, CancellationToken ct,
        [FromQuery] int page = 1, [FromQuery] int pageSize = Paging.DefaultPageSize, [FromQuery] bool includeVoided = false) =>
        _payments.ListAsync(clientId, contractId, page, pageSize, includeVoided, ct);

    [HttpGet("{id:int}")]
    [Authorize(Roles = Roles.CashierOrAdmin)]
    public Task<PaymentDto> Get(int id, CancellationToken ct) => _payments.GetAsync(id, ct);

    /// <summary>
    /// Registra un pago. Con la cabecera <c>Idempotency-Key</c> (recomendada; p. ej. un UUID por intento de cobro),
    /// repetir la solicitud devuelve 200 con el pago original y <c>Idempotent-Replayed: true</c> en lugar de
    /// cobrar dos veces; la misma clave con otro contenido devuelve 409 <c>idempotency_key_reused</c>.
    /// </summary>
    [HttpPost]
    [Authorize(Roles = Roles.Cashier)]
    [ProducesResponseType<PaymentDto>(StatusCodes.Status201Created)]
    [ProducesResponseType<PaymentDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<PaymentDto>> Create(CreatePaymentRequest request, CancellationToken ct,
        [FromHeader(Name = IdempotencyKeyHeader)] string? idempotencyKey = null)
    {
        // El parámetro documenta la cabecera en OpenAPI, pero se lee en bruto: el enlace de modelos convierte "" en null
        // y una clave vacía es un error del cliente (400), no una petición sin clave.
        _ = idempotencyKey;
        var key = Request.Headers.TryGetValue(IdempotencyKeyHeader, out var values) ? values.ToString() : null;
        var (payment, replayed) = await _payments.CreateAsync(request, key, ct);
        if (!replayed) return CreatedAtAction(nameof(Get), new { id = payment.PaymentId }, payment);
        Response.Headers[ReplayedHeader] = "true";
        return Ok(payment);
    }

    /// <summary>Comprobante del pago en PDF (también de un pago anulado, marcado como tal).</summary>
    [HttpGet("{id:int}/receipt")]
    [Authorize(Roles = Roles.CashierOrAdmin)]
    [Produces("application/pdf")]
    public async Task<FileContentResult> Receipt(int id, CancellationToken ct) =>
        File(await _payments.ReceiptAsync(id, ct), "application/pdf", $"comprobante-{id:D6}.pdf");

    /// <summary>Anula un pago con motivo (registra usuario y fecha). Sustituye al DELETE sin motivo.</summary>
    [HttpPost("{id:int}/void")]
    [Authorize(Roles = Roles.Admin)]
    public Task<PaymentDto> Void(int id, VoidPaymentRequest request, CancellationToken ct) => _payments.VoidAsync(id, request, ct);

    public const string IdempotencyKeyHeader = "Idempotency-Key";
    public const string ReplayedHeader = "Idempotent-Replayed";
}
