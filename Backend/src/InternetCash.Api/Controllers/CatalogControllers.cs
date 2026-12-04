using InternetCash.Application.Dtos;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/services")]
[Authorize]
public class ServicesController : ControllerBase
{
    private readonly InternetServiceAppService _services;

    public ServicesController(InternetServiceAppService services) => _services = services;

    [HttpGet]
    public Task<IReadOnlyList<ServiceDto>> List([FromQuery] bool? active, CancellationToken ct) => _services.ListAsync(active, ct);

    [HttpGet("{id:int}")]
    public Task<ServiceDto> Get(int id, CancellationToken ct) => _services.GetAsync(id, ct);

    [HttpPost]
    [Authorize(Roles = Roles.Admin)]
    public async Task<ActionResult<ServiceDto>> Create(ServiceRequest request, CancellationToken ct)
    {
        var service = await _services.CreateAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = service.ServiceId }, service);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = Roles.Admin)]
    public Task<ServiceDto> Update(int id, ServiceRequest request, CancellationToken ct) => _services.UpdateAsync(id, request, ct);

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Admin)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _services.DeleteAsync(id, ct);
        return NoContent();
    }

    // ----- Equipos (device) -----
    [HttpGet("{id:int}/devices")]
    public Task<IReadOnlyList<DeviceDto>> Devices(int id, CancellationToken ct) => _services.ListDevicesAsync(id, ct);

    [HttpPost("{id:int}/devices")]
    [Authorize(Roles = Roles.Admin)]
    public Task<DeviceDto> AddDevice(int id, DeviceRequest request, CancellationToken ct) => _services.AddDeviceAsync(id, request, ct);

    [HttpPut("{id:int}/devices/{deviceId:int}")]
    [Authorize(Roles = Roles.Admin)]
    public Task<DeviceDto> UpdateDevice(int id, int deviceId, DeviceRequest request, CancellationToken ct) =>
        _services.UpdateDeviceAsync(id, deviceId, request, ct);

    [HttpDelete("{id:int}/devices/{deviceId:int}")]
    [Authorize(Roles = Roles.Admin)]
    public async Task<IActionResult> DeleteDevice(int id, int deviceId, CancellationToken ct)
    {
        await _services.DeleteDeviceAsync(id, deviceId, ct);
        return NoContent();
    }
}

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
    [Authorize(Roles = Domain.Roles.Admin)]
    public async Task<ActionResult<MethodPaymentDto>> Create(MethodPaymentRequest request, CancellationToken ct)
    {
        var method = await _catalogs.CreateMethodPaymentAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = method.MethodPaymentId }, method);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = Domain.Roles.Admin)]
    public Task<MethodPaymentDto> Update(int id, MethodPaymentRequest request, CancellationToken ct) =>
        _catalogs.UpdateMethodPaymentAsync(id, request, ct);

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Domain.Roles.Admin)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _catalogs.DeleteMethodPaymentAsync(id, ct);
        return NoContent();
    }
}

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
    [Authorize(Roles = Domain.Roles.Admin)]
    public async Task<ActionResult<CatalogItemDto>> Create(AttentionTypeRequest request, CancellationToken ct)
    {
        var type = await _catalogs.CreateAttentionTypeAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = type.Id }, type);
    }

    [HttpPut("{id}")]
    [Authorize(Roles = Domain.Roles.Admin)]
    public Task<CatalogItemDto> Update(string id, AttentionTypeRequest request, CancellationToken ct) =>
        _catalogs.UpdateAttentionTypeAsync(id, request, ct);

    [HttpDelete("{id}")]
    [Authorize(Roles = Domain.Roles.Admin)]
    public async Task<IActionResult> Delete(string id, CancellationToken ct)
    {
        await _catalogs.DeleteAttentionTypeAsync(id, ct);
        return NoContent();
    }
}
