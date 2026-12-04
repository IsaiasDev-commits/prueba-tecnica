using InternetCash.Application.Dtos;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/cashes")]
[Authorize]
public class CashesController : ControllerBase
{
    private readonly CashAppService _cashes;

    public CashesController(CashAppService cashes) => _cashes = cashes;

    [HttpGet]
    [Authorize(Roles = Roles.AdminOrManager)]
    public Task<IReadOnlyList<CashDto>> List(CancellationToken ct) => _cashes.ListAsync(ct);

    [HttpGet("{id:int}")]
    [Authorize(Roles = Roles.AdminOrManager)]
    public Task<CashDto> Get(int id, CancellationToken ct) => _cashes.GetAsync(id, ct);

    [HttpPost]
    [Authorize(Roles = Roles.AdminOrManager)]
    public async Task<ActionResult<CashDto>> Create(CashRequest request, CancellationToken ct)
    {
        var cash = await _cashes.CreateAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = cash.CashId }, cash);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = Roles.AdminOrManager)]
    public Task<CashDto> Update(int id, CashRequest request, CancellationToken ct) => _cashes.UpdateAsync(id, request, ct);

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.AdminOrManager)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _cashes.DeleteAsync(id, ct);
        return NoContent();
    }

    /// <summary>Asigna un cajero a la caja (máximo 2). Usa el SP sp_assign_user_cash.</summary>
    [HttpPost("{id:int}/users")]
    [Authorize(Roles = Roles.AdminOrManager)]
    public Task<CashDto> AssignUser(int id, AssignUserRequest request, CancellationToken ct) =>
        _cashes.AssignUserAsync(id, request.UserId, ct);

    [HttpDelete("{id:int}/users/{userId:int}")]
    [Authorize(Roles = Roles.AdminOrManager)]
    public Task<CashDto> UnassignUser(int id, int userId, CancellationToken ct) => _cashes.UnassignUserAsync(id, userId, ct);

    /// <summary>Cajas asignadas al cajero autenticado.</summary>
    [HttpGet("mine")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<IReadOnlyList<CashDto>> Mine(CancellationToken ct) => _cashes.MyCashesAsync(ct);

    /// <summary>Sesión de caja abierta del cajero autenticado (204 si no tiene).</summary>
    [HttpGet("session")]
    [Authorize(Roles = Roles.Cashier)]
    public async Task<ActionResult<CashSessionDto>> MySession(CancellationToken ct) =>
        await _cashes.MySessionAsync(ct) is { } session ? session : NoContent();

    /// <summary>Abre la caja en exclusiva (409 si otro cajero la está operando). Usa el SP sp_open_cash_session.</summary>
    [HttpPost("{id:int}/open")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<CashSessionDto> Open(int id, CancellationToken ct) => _cashes.OpenSessionAsync(id, ct);

    [HttpPost("{id:int}/close")]
    [Authorize(Roles = Roles.Cashier)]
    public async Task<IActionResult> Close(int id, CancellationToken ct)
    {
        await _cashes.CloseSessionAsync(id, ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/turns")]
[Authorize]
public class TurnsController : ControllerBase
{
    private readonly TurnAppService _turns;

    public TurnsController(TurnAppService turns) => _turns = turns;

    [HttpGet]
    public Task<IReadOnlyList<TurnDto>> List([FromQuery] int? cashId, [FromQuery] DateOnly? date, [FromQuery] string? statusId,
        [FromQuery] bool onlyMine, CancellationToken ct) =>
        _turns.ListAsync(new TurnFilter(cashId, date, statusId, onlyMine), ct);

    [HttpGet("{id:int}")]
    public Task<TurnDto> Get(int id, CancellationToken ct) => _turns.GetAsync(id, ct);

    /// <summary>Turnos pendientes / en atención del día para la caja abierta por el cajero.</summary>
    [HttpGet("queue/{cashId:int}")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<IReadOnlyList<TurnDto>> Queue(int cashId, CancellationToken ct) => _turns.QueueAsync(cashId, ct);

    /// <summary>Asigna un turno a una caja. El código (AC0001, PS0001...) se genera con el SP sp_create_turn.</summary>
    [HttpPost]
    [Authorize(Roles = Roles.AdminOrManager)]
    public async Task<ActionResult<TurnDto>> Create(CreateTurnRequest request, CancellationToken ct)
    {
        var turn = await _turns.CreateAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = turn.TurnId }, turn);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = Roles.AdminOrManager)]
    public Task<TurnDto> Update(int id, UpdateTurnRequest request, CancellationToken ct) => _turns.UpdateAsync(id, request, ct);

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.AdminOrManager)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _turns.DeleteAsync(id, ct);
        return NoContent();
    }

    [HttpPost("{id:int}/call")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<TurnDto> Call(int id, CancellationToken ct) => _turns.CallAsync(id, ct);

    [HttpPost("{id:int}/finish")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<TurnDto> Finish(int id, CancellationToken ct) => _turns.FinishAsync(id, ct);

    [HttpPost("{id:int}/cancel")]
    public Task<TurnDto> Cancel(int id, CancellationToken ct) => _turns.CancelAsync(id, ct);
}

[ApiController]
[Route("api/attentions")]
[Authorize]
public class AttentionsController : ControllerBase
{
    private readonly AttentionAppService _attentions;

    public AttentionsController(AttentionAppService attentions) => _attentions = attentions;

    // Datos de clientes: mismo criterio de mínimo privilegio que /api/clients (el gestor no los necesita).
    [HttpGet]
    [Authorize(Roles = Roles.Cashier + "," + Roles.Admin)]
    public Task<IReadOnlyList<AttentionDto>> List([FromQuery] int? turnId, [FromQuery] int? clientId, CancellationToken ct) =>
        _attentions.ListAsync(turnId, clientId, ct);

    [HttpGet("{id:int}")]
    [Authorize(Roles = Roles.Cashier + "," + Roles.Admin)]
    public Task<AttentionDto> Get(int id, CancellationToken ct) => _attentions.GetAsync(id, ct);

    [HttpPost]
    [Authorize(Roles = Roles.Cashier)]
    public async Task<ActionResult<AttentionDto>> Create(CreateAttentionRequest request, CancellationToken ct)
    {
        var attention = await _attentions.CreateAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = attention.AttentionId }, attention);
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Admin)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _attentions.DeleteAsync(id, ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/contracts")]
[Authorize]
public class ContractsController : ControllerBase
{
    private readonly ContractAppService _contracts;

    public ContractsController(ContractAppService contracts) => _contracts = contracts;

    // Contratos con nombre e identificación del cliente: mismo criterio que /api/clients.
    [HttpGet]
    [Authorize(Roles = Roles.Cashier + "," + Roles.Admin)]
    public Task<IReadOnlyList<ContractDto>> List([FromQuery] int? clientId, [FromQuery] string? statusId, CancellationToken ct) =>
        _contracts.ListAsync(clientId, statusId, ct);

    [HttpGet("{id:int}")]
    [Authorize(Roles = Roles.Cashier + "," + Roles.Admin)]
    public Task<ContractDto> Get(int id, CancellationToken ct) => _contracts.GetAsync(id, ct);

    /// <summary>Contratación de un servicio de internet (requiere turno en atención).</summary>
    [HttpPost]
    [Authorize(Roles = Roles.Cashier)]
    public async Task<ActionResult<ContractDto>> Create(CreateContractRequest request, CancellationToken ct)
    {
        var contract = await _contracts.CreateAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = contract.ContractId }, contract);
    }

    /// <summary>Cambio de servicio: VIG/REN → SUS y nuevo contrato REN con la misma fecha fin (SP sp_change_contract_service).</summary>
    [HttpPost("{id:int}/change-service")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<ContractDto> ChangeService(int id, ChangeServiceRequest request, CancellationToken ct) =>
        _contracts.ChangeServiceAsync(id, request, ct);

    [HttpPost("{id:int}/change-payment-method")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<ContractDto> ChangePaymentMethod(int id, ChangePaymentMethodRequest request, CancellationToken ct) =>
        _contracts.ChangePaymentMethodAsync(id, request, ct);

    /// <summary>Cancelación: actualiza estado (CAN) y fecha fin.</summary>
    [HttpPost("{id:int}/cancel")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<ContractDto> Cancel(int id, CancelContractRequest request, CancellationToken ct) =>
        _contracts.CancelAsync(id, request, ct);

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Admin)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _contracts.DeleteAsync(id, ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/payments")]
[Authorize]
public class PaymentsController : ControllerBase
{
    private readonly PaymentAppService _payments;

    public PaymentsController(PaymentAppService payments) => _payments = payments;

    // Pagos con nombre del cliente: mismo criterio que /api/clients.
    [HttpGet]
    [Authorize(Roles = Roles.Cashier + "," + Roles.Admin)]
    public Task<IReadOnlyList<PaymentDto>> List([FromQuery] int? clientId, [FromQuery] int? contractId, CancellationToken ct) =>
        _payments.ListAsync(clientId, contractId, ct);

    [HttpGet("{id:int}")]
    [Authorize(Roles = Roles.Cashier + "," + Roles.Admin)]
    public Task<PaymentDto> Get(int id, CancellationToken ct) => _payments.GetAsync(id, ct);

    [HttpPost]
    [Authorize(Roles = Roles.Cashier)]
    public async Task<ActionResult<PaymentDto>> Create(CreatePaymentRequest request, CancellationToken ct)
    {
        var payment = await _payments.CreateAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = payment.PaymentId }, payment);
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Admin)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _payments.DeleteAsync(id, ct);
        return NoContent();
    }
}
