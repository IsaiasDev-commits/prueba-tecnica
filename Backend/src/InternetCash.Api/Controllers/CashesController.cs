using InternetCash.Application.Dtos.Cashes;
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
    private readonly CashSessionAppService _sessions;

    public CashesController(CashAppService cashes, CashSessionAppService sessions)
    {
        _cashes = cashes;
        _sessions = sessions;
    }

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

    /// <summary>Arqueo previo de la sesión abierta del cajero: cobros por forma de pago y efectivo esperado.</summary>
    [HttpGet("session/summary")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<CashSessionSummaryDto> MySessionSummary(CancellationToken ct) => _sessions.CurrentAsync(ct);

    /// <summary>
    /// Abre la caja en exclusiva (409 si otro cajero la está operando). Usa el SP sp_open_cash_session. Cuerpo opcional
    /// con el fondo inicial.
    /// </summary>
    [HttpPost("{id:int}/open")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<CashSessionDto> Open(int id, [FromBody] OpenCashRequest? request, CancellationToken ct) =>
        _cashes.OpenSessionAsync(id, request?.OpeningAmount, ct);

    /// <summary>
    /// Cierra la caja con arqueo: efectivo contado y, si no cuadra con el esperado, una observación (400 si falta).
    /// Devuelve el arqueo.
    /// </summary>
    [HttpPost("{id:int}/close")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<CashSessionSummaryDto> Close(int id, CloseCashRequest request, CancellationToken ct) =>
        _cashes.CloseSessionAsync(id, request, ct);
}
