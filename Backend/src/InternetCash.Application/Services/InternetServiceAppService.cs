using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.InternetServices;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using InternetCash.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

/// <summary>Servicios de internet (planes) y sus equipos.</summary>
public class InternetServiceAppService
{
    private const string DuplicateServiceNameMessage = "Ya existe un servicio con ese nombre.";

    private readonly IAppDbContext _db;

    public InternetServiceAppService(IAppDbContext db) => _db = db;

    public async Task<IReadOnlyList<ServiceDto>> ListAsync(bool? active, CancellationToken ct = default)
    {
        var query = _db.Services.AsNoTracking();
        if (active is { } a) query = query.Where(s => s.Active == a);
        return await query.OrderBy(s => s.SpeedMbps).ToDto().ToListAsync(ct);
    }

    public async Task<ServiceDto> GetAsync(int id, CancellationToken ct = default) =>
        await _db.Services.Where(s => s.ServiceId == id).ToDto().FirstOrDefaultAsync(ct)
        ?? throw new NotFoundException("Servicio no encontrado.");

    public async Task<ServiceDto> CreateAsync(ServiceRequest request, CancellationToken ct = default)
    {
        await ValidateAsync(request, null, ct);
        var service = new Service();
        Apply(service, request);
        foreach (var name in CleanDevices(request.Devices))
            service.Devices.Add(new Device { DeviceName = name });
        _db.Services.Add(service);
        await _db.SaveUniqueAsync(DuplicateServiceNameMessage, ct);
        return await GetAsync(service.ServiceId, ct);
    }

    /// <summary>Actualiza el servicio; si se envía la lista de equipos se sincroniza (eliminación lógica de los retirados).</summary>
    public async Task<ServiceDto> UpdateAsync(int id, ServiceRequest request, CancellationToken ct = default)
    {
        var service = await _db.Services.Include(s => s.Devices).FirstOrDefaultAsync(s => s.ServiceId == id, ct)
                      ?? throw new NotFoundException("Servicio no encontrado.");
        await ValidateAsync(request, id, ct);
        Apply(service, request);
        if (request.Devices is not null)
        {
            var names = CleanDevices(request.Devices);
            foreach (var d in service.Devices.Where(d => !names.Contains(d.DeviceName, StringComparer.OrdinalIgnoreCase)))
                d.IsDeleted = true;
            foreach (var name in names.Where(n => !service.Devices.Any(d => d.DeviceName.Equals(n, StringComparison.OrdinalIgnoreCase))))
                service.Devices.Add(new Device { DeviceName = name });
        }
        await _db.SaveUniqueAsync(DuplicateServiceNameMessage, ct);
        return await GetAsync(id, ct);
    }

    public async Task DeleteAsync(int id, CancellationToken ct = default)
    {
        var service = await _db.Services.Include(s => s.Devices).FirstOrDefaultAsync(s => s.ServiceId == id, ct)
                      ?? throw new NotFoundException("Servicio no encontrado.");
        if (await _db.Contracts.AnyAsync(c => c.ServiceId == id && ContractStatuses.ActiveStatuses.Contains(c.StatusId), ct))
            throw new BusinessRuleException("El servicio tiene contratos vigentes; desactívelo en lugar de eliminarlo.");
        service.IsDeleted = true;
        service.Active = false;
        foreach (var d in service.Devices) d.IsDeleted = true;
        await _db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<DeviceDto>> ListDevicesAsync(int serviceId, CancellationToken ct = default) =>
        await _db.Devices.Where(d => d.ServiceId == serviceId).OrderBy(d => d.DeviceName)
            .Select(d => new DeviceDto(d.DeviceId, d.DeviceName)).ToListAsync(ct);

    public async Task<DeviceDto> AddDeviceAsync(int serviceId, DeviceRequest request, CancellationToken ct = default)
    {
        if (!await _db.Services.AnyAsync(s => s.ServiceId == serviceId, ct)) throw new NotFoundException("Servicio no encontrado.");
        var device = new Device { ServiceId = serviceId, DeviceName = ValidateDevice(request) };
        _db.Devices.Add(device);
        await _db.SaveChangesAsync(ct);
        return new DeviceDto(device.DeviceId, device.DeviceName);
    }

    public async Task<DeviceDto> UpdateDeviceAsync(int serviceId, int deviceId, DeviceRequest request, CancellationToken ct = default)
    {
        var device = await _db.Devices.FirstOrDefaultAsync(d => d.DeviceId == deviceId && d.ServiceId == serviceId, ct)
                     ?? throw new NotFoundException("Equipo no encontrado.");
        device.DeviceName = ValidateDevice(request);
        await _db.SaveChangesAsync(ct);
        return new DeviceDto(device.DeviceId, device.DeviceName);
    }

    public async Task DeleteDeviceAsync(int serviceId, int deviceId, CancellationToken ct = default)
    {
        var device = await _db.Devices.FirstOrDefaultAsync(d => d.DeviceId == deviceId && d.ServiceId == serviceId, ct)
                     ?? throw new NotFoundException("Equipo no encontrado.");
        device.IsDeleted = true;
        await _db.SaveChangesAsync(ct);
    }

    private async Task ValidateAsync(ServiceRequest r, int? id, CancellationToken ct)
    {
        var errors = new RuleErrors();
        errors.AddIf("serviceName", CommonRules.ValidateRequired(r.ServiceName, "El nombre del servicio", FieldLengths.Services.Name));
        errors.AddIf("serviceDescription", CommonRules.ValidateRequired(r.ServiceDescription, "La descripción", FieldLengths.Services.Description));
        if (r.SpeedMbps is < BusinessLimits.MinSpeedMbps or > BusinessLimits.MaxSpeedMbps)
            errors.Add("speedMbps", $"La velocidad debe estar entre {BusinessLimits.MinSpeedMbps} y {BusinessLimits.MaxSpeedMbps} Mbps.");
        // Se valida el precio ya redondeado a 2 decimales (el que se almacena): 0.001 no puede guardarse como 0.00.
        if (!Money.TryCreatePositive(r.Price, out _)) errors.Add("price", "El precio debe ser mayor a 0 y menor a 100 000 000.");
        if (r.Devices?.Any(d => d?.Trim().Length > FieldLengths.Services.DeviceName) == true)
            errors.Add("devices", $"El nombre del equipo no puede superar {FieldLengths.Services.DeviceName} caracteres.");
        if (!errors.HasErrors && await _db.Services.AnyAsync(s => s.ServiceName == r.ServiceName.Trim() && s.ServiceId != id, ct))
            errors.Add("serviceName", "Ya existe un servicio con ese nombre.");
        errors.ThrowIfAny();
    }

    private static void Apply(Service s, ServiceRequest r)
    {
        s.ServiceName = r.ServiceName.Trim();
        s.ServiceDescription = r.ServiceDescription.Trim();
        s.SpeedMbps = r.SpeedMbps;
        s.Price = Money.Normalize(r.Price);
        s.Active = r.Active;
    }

    private static List<string> CleanDevices(IEnumerable<string>? devices) =>
        (devices ?? Enumerable.Empty<string>()).Where(d => !string.IsNullOrWhiteSpace(d)).Select(d => d.Trim())
        .Distinct(StringComparer.OrdinalIgnoreCase).ToList();

    private static string ValidateDevice(DeviceRequest request)
    {
        var error = CommonRules.ValidateRequired(request.DeviceName, "El nombre del equipo", FieldLengths.Services.DeviceName);
        if (error is not null) throw new ValidationException("deviceName", error);
        return request.DeviceName.Trim();
    }
}
