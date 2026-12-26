using InternetCash.Application.Dtos.Catalogs;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/attention-types")]
[Authorize]
public class AttentionTypesController : ControllerBase
{
    private readonly CatalogAppService _catalogs;

    public AttentionTypesController(CatalogAppService catalogs) => _catalogs = catalogs;

    [HttpGet]
    public Task<IReadOnlyList<CatalogItemDto>> List(CancellationToken ct) => _catalogs.AttentionTypesAsync(ct);

    [HttpGet("{id}")]
    public Task<CatalogItemDto> Get(string id, CancellationToken ct) => _catalogs.GetAttentionTypeAsync(id, ct);

    [HttpPost]
    [Authorize(Roles = Roles.Admin)]
    public async Task<ActionResult<CatalogItemDto>> Create(AttentionTypeRequest request, CancellationToken ct)
    {
        var type = await _catalogs.CreateAttentionTypeAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = type.Id }, type);
    }

    [HttpPut("{id}")]
    [Authorize(Roles = Roles.Admin)]
    public Task<CatalogItemDto> Update(string id, AttentionTypeRequest request, CancellationToken ct) =>
        _catalogs.UpdateAttentionTypeAsync(id, request, ct);

    [HttpDelete("{id}")]
    [Authorize(Roles = Roles.Admin)]
    public async Task<IActionResult> Delete(string id, CancellationToken ct)
    {
        await _catalogs.DeleteAttentionTypeAsync(id, ct);
        return NoContent();
    }
}
