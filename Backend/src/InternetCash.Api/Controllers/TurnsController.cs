using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Dtos.Turns;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/turns")]
[Authorize]
public class TurnsController : ControllerBase
{
    private readonly TurnAppService _turns;

    public TurnsController(TurnAppService turns) => _turns = turns;

    [HttpGet]
    public Task<PagedResult<TurnDto>> List([FromQuery] int? cashId, [FromQuery] DateOnly? date, [FromQuery] string? statusId,
        [FromQuery] bool onlyMine, CancellationToken ct, [FromQuery] int page = 1, [FromQuery] int pageSize = Paging.DefaultPageSize) =>
        _turns.ListAsync(new TurnFilter(cashId, date, statusId, onlyMine), page, pageSize, ct);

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
