using InternetCash.Application.Dtos.Catalogs;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/method-payments")]
[Authorize]
public class MethodPaymentsController : ControllerBase
{
    private readonly CatalogAppService _catalogs;

    public MethodPaymentsController(CatalogAppService catalogs) => _catalogs = catalogs;

    [HttpGet]
    public Task<IReadOnlyList<MethodPaymentDto>> List(CancellationToken ct) => _catalogs.MethodPaymentsAsync(ct);

    [HttpGet("{id:int}")]
    public Task<MethodPaymentDto> Get(int id, CancellationToken ct) => _catalogs.GetMethodPaymentAsync(id, ct);

    [HttpPost]
    [Authorize(Roles = Roles.Admin)]
    public async Task<ActionResult<MethodPaymentDto>> Create(MethodPaymentRequest request, CancellationToken ct)
    {
        var method = await _catalogs.CreateMethodPaymentAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = method.MethodPaymentId }, method);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = Roles.Admin)]
    public Task<MethodPaymentDto> Update(int id, MethodPaymentRequest request, CancellationToken ct) =>
        _catalogs.UpdateMethodPaymentAsync(id, request, ct);

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Admin)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _catalogs.DeleteMethodPaymentAsync(id, ct);
        return NoContent();
    }
}
