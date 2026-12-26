using InternetCash.Application.Dtos.InternetServices;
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
