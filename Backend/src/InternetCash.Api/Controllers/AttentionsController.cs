using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Attentions;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/attentions")]
[Authorize]
public class AttentionsController : ControllerBase
{
    private readonly AttentionAppService _attentions;

    public AttentionsController(AttentionAppService attentions) => _attentions = attentions;

    // Datos de clientes: mismo criterio de mínimo privilegio que /api/clients (el gestor no los necesita).
    [HttpGet]
    [Authorize(Roles = Roles.CashierOrAdmin)]
    public Task<PagedResult<AttentionDto>> List([FromQuery] int? turnId, [FromQuery] int? clientId, CancellationToken ct,
        [FromQuery] int page = 1, [FromQuery] int pageSize = Paging.DefaultPageSize) => _attentions.ListAsync(turnId, clientId, page, pageSize, ct);

    [HttpGet("{id:int}")]
    [Authorize(Roles = Roles.CashierOrAdmin)]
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
