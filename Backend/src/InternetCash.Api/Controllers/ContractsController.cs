using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Dtos.Contracts;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/contracts")]
[Authorize]
public class ContractsController : ControllerBase
{
    private readonly ContractAppService _contracts;

    public ContractsController(ContractAppService contracts) => _contracts = contracts;

    // Contratos con nombre e identificación del cliente: mismo criterio que /api/clients.
    [HttpGet]
    [Authorize(Roles = Roles.CashierOrAdmin)]
    public Task<PagedResult<ContractDto>> List([FromQuery] int? clientId, [FromQuery] string? statusId, CancellationToken ct,
        [FromQuery] int page = 1, [FromQuery] int pageSize = Paging.DefaultPageSize) => _contracts.ListAsync(clientId, statusId, page, pageSize, ct);

    [HttpGet("{id:int}")]
    [Authorize(Roles = Roles.CashierOrAdmin)]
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
