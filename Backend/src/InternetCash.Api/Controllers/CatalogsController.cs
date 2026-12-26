using InternetCash.Application.Dtos.Catalogs;
using InternetCash.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

/// <summary>Catálogos de estados (solo lectura: dirigen la lógica de negocio) y roles.</summary>
[ApiController]
[Route("api/catalogs")]
[Authorize]
public class CatalogsController : ControllerBase
{
    private readonly CatalogAppService _catalogs;

    public CatalogsController(CatalogAppService catalogs) => _catalogs = catalogs;

    [HttpGet("roles")]
    public Task<IReadOnlyList<RolDto>> Roles(CancellationToken ct) => _catalogs.RolesAsync(ct);

    [HttpGet("user-statuses")]
    public Task<IReadOnlyList<CatalogItemDto>> UserStatuses(CancellationToken ct) => _catalogs.UserStatusesAsync(ct);

    [HttpGet("attention-statuses")]
    public Task<IReadOnlyList<CatalogItemDto>> AttentionStatuses(CancellationToken ct) => _catalogs.AttentionStatusesAsync(ct);

    [HttpGet("contract-statuses")]
    public Task<IReadOnlyList<CatalogItemDto>> ContractStatuses(CancellationToken ct) => _catalogs.ContractStatusesAsync(ct);
}
