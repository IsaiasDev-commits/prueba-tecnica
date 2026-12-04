using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

/// <summary>Servicios de internet (planes) y sus equipos.</summary>
public class InternetServiceAppService
{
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
        await SaveUniqueAsync(ct);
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
        await SaveUniqueAsync(ct);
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
        errors.AddIf("serviceName", CommonRules.ValidateRequired(r.ServiceName, "El nombre del servicio", 100));
        errors.AddIf("serviceDescription", CommonRules.ValidateRequired(r.ServiceDescription, "La descripción", 150));
        if (r.SpeedMbps is < 1 or > 100_000) errors.Add("speedMbps", "La velocidad debe estar entre 1 y 100000 Mbps.");
        // Se valida el precio ya redondeado a 2 decimales (el que se almacena): 0.001 no puede guardarse como 0.00.
        if (decimal.Round(r.Price, 2) <= 0 || r.Price > 99_999_999m) errors.Add("price", "El precio debe ser mayor a 0 y menor a 100 000 000.");
        if (r.Devices?.Any(d => d?.Trim().Length > 50) == true) errors.Add("devices", "El nombre del equipo no puede superar 50 caracteres.");
        if (!errors.HasErrors && await _db.Services.AnyAsync(s => s.ServiceName == r.ServiceName.Trim() && s.ServiceId != id, ct))
            errors.Add("serviceName", "Ya existe un servicio con ese nombre.");
        errors.ThrowIfAny();
    }

    /// <summary>Altas/renombres simultáneos con el mismo nombre: el índice único filtrado decide y se responde 409 (no 500).</summary>
    private async Task SaveUniqueAsync(CancellationToken ct)
    {
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.IsUniqueViolation())
        {
            throw new ConflictException("Ya existe un servicio con ese nombre.");
        }
    }

    private static void Apply(Service s, ServiceRequest r)
    {
        s.ServiceName = r.ServiceName.Trim();
        s.ServiceDescription = r.ServiceDescription.Trim();
        s.SpeedMbps = r.SpeedMbps;
        s.Price = decimal.Round(r.Price, 2);
        s.Active = r.Active;
    }

    private static List<string> CleanDevices(IEnumerable<string>? devices) =>
        (devices ?? Enumerable.Empty<string>()).Where(d => !string.IsNullOrWhiteSpace(d)).Select(d => d.Trim())
        .Distinct(StringComparer.OrdinalIgnoreCase).ToList();

    private static string ValidateDevice(DeviceRequest request)
    {
        var error = CommonRules.ValidateRequired(request.DeviceName, "El nombre del equipo", 50);
        if (error is not null) throw new ValidationException("deviceName", error);
        return request.DeviceName.Trim();
    }
}

/// <summary>Catálogos del sistema. Los estados son de solo lectura (dirigen la lógica de negocio).</summary>
public class CatalogAppService
{
    private readonly IAppDbContext _db;

    public CatalogAppService(IAppDbContext db) => _db = db;

    public async Task<IReadOnlyList<RolDto>> RolesAsync(CancellationToken ct = default) =>
        await _db.Roles.OrderBy(r => r.RolId).Select(r => new RolDto(r.RolId, r.RolName)).ToListAsync(ct);

    public async Task<IReadOnlyList<CatalogItemDto>> UserStatusesAsync(CancellationToken ct = default) =>
        await _db.UserStatuses.Select(s => new CatalogItemDto(s.StatusId, s.Description)).ToListAsync(ct);

    public async Task<IReadOnlyList<CatalogItemDto>> AttentionStatusesAsync(CancellationToken ct = default) =>
        await _db.AttentionStatuses.Select(s => new CatalogItemDto(s.StatusId, s.Description)).ToListAsync(ct);

    public async Task<IReadOnlyList<CatalogItemDto>> ContractStatusesAsync(CancellationToken ct = default) =>
        await _db.StatusContracts.Select(s => new CatalogItemDto(s.StatusId, s.Description)).ToListAsync(ct);

    // ----- Formas de pago (CRUD) -----
    public async Task<IReadOnlyList<MethodPaymentDto>> MethodPaymentsAsync(CancellationToken ct = default) =>
        await _db.MethodPayments.OrderBy(m => m.Description).Select(m => new MethodPaymentDto(m.MethodPaymentId, m.Description)).ToListAsync(ct);

    public async Task<MethodPaymentDto> GetMethodPaymentAsync(int id, CancellationToken ct = default) =>
        await _db.MethodPayments.Where(m => m.MethodPaymentId == id).Select(m => new MethodPaymentDto(m.MethodPaymentId, m.Description))
            .FirstOrDefaultAsync(ct) ?? throw new NotFoundException("Forma de pago no encontrada.");

    public async Task<MethodPaymentDto> CreateMethodPaymentAsync(MethodPaymentRequest request, CancellationToken ct = default)
    {
        var description = await ValidateMethodAsync(request, null, ct);
        var method = new MethodPayment { Description = description };
        _db.MethodPayments.Add(method);
        await SaveMethodAsync(ct);
        return new MethodPaymentDto(method.MethodPaymentId, method.Description);
    }

    public async Task<MethodPaymentDto> UpdateMethodPaymentAsync(int id, MethodPaymentRequest request, CancellationToken ct = default)
    {
        var method = await _db.MethodPayments.FirstOrDefaultAsync(m => m.MethodPaymentId == id, ct)
                     ?? throw new NotFoundException("Forma de pago no encontrada.");
        method.Description = await ValidateMethodAsync(request, id, ct);
        await SaveMethodAsync(ct);
        return new MethodPaymentDto(method.MethodPaymentId, method.Description);
    }

    public async Task DeleteMethodPaymentAsync(int id, CancellationToken ct = default)
    {
        var method = await _db.MethodPayments.FirstOrDefaultAsync(m => m.MethodPaymentId == id, ct)
                     ?? throw new NotFoundException("Forma de pago no encontrada.");
        if (await _db.Contracts.AnyAsync(c => c.MethodPaymentId == id && ContractStatuses.ActiveStatuses.Contains(c.StatusId), ct))
            throw new BusinessRuleException("La forma de pago está en uso por contratos vigentes.");
        method.IsDeleted = true;
        await _db.SaveChangesAsync(ct);
    }

    private async Task SaveMethodAsync(CancellationToken ct)
    {
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.IsUniqueViolation())
        {
            throw new ConflictException("Ya existe una forma de pago con esa descripción.");
        }
    }

    private async Task<string> ValidateMethodAsync(MethodPaymentRequest request, int? id, CancellationToken ct)
    {
        var error = CommonRules.ValidateRequired(request.Description, "La descripción", 50);
        if (error is not null) throw new ValidationException("description", error);
        var description = request.Description.Trim();
        if (await _db.MethodPayments.AnyAsync(m => m.Description == description && m.MethodPaymentId != id, ct))
            throw new ValidationException("description", "Ya existe una forma de pago con esa descripción.");
        return description;
    }

    // ----- Tipos de atención (CRUD) -----
    public async Task<IReadOnlyList<CatalogItemDto>> AttentionTypesAsync(CancellationToken ct = default) =>
        await _db.AttentionTypes.OrderBy(a => a.AttentionTypeId).Select(a => new CatalogItemDto(a.AttentionTypeId, a.Description)).ToListAsync(ct);

    public async Task<CatalogItemDto> GetAttentionTypeAsync(string id, CancellationToken ct = default) =>
        await _db.AttentionTypes.Where(a => a.AttentionTypeId == id).Select(a => new CatalogItemDto(a.AttentionTypeId, a.Description))
            .FirstOrDefaultAsync(ct) ?? throw new NotFoundException("Tipo de atención no encontrado.");

    public async Task<CatalogItemDto> CreateAttentionTypeAsync(AttentionTypeRequest request, CancellationToken ct = default)
    {
        var errors = new RuleErrors();
        var id = request.AttentionTypeId?.Trim().ToUpperInvariant() ?? string.Empty;
        if (!TurnRules.IsValidPrefix(id)) errors.Add("attentionTypeId", "El código debe tener 2 letras mayúsculas (prefijo del turno).");
        errors.AddIf("description", CommonRules.ValidateRequired(request.Description, "La descripción", 100));
        var existing = errors.HasErrors ? null
            : await _db.AttentionTypes.IgnoreQueryFilters().FirstOrDefaultAsync(a => a.AttentionTypeId == id, ct);
        if (existing is { IsDeleted: false }) errors.Add("attentionTypeId", "El código ya existe.");
        errors.ThrowIfAny();

        // El código es la PK (y el prefijo de turnos históricos): si fue eliminado lógicamente se reactiva.
        var type = existing ?? new AttentionType { AttentionTypeId = id };
        type.Description = request.Description.Trim();
        type.IsDeleted = false;
        if (existing is null) _db.AttentionTypes.Add(type);
        await _db.SaveChangesAsync(ct);
        return new CatalogItemDto(type.AttentionTypeId, type.Description);
    }

    public async Task<CatalogItemDto> UpdateAttentionTypeAsync(string id, AttentionTypeRequest request, CancellationToken ct = default)
    {
        var type = await _db.AttentionTypes.FirstOrDefaultAsync(a => a.AttentionTypeId == id, ct)
                   ?? throw new NotFoundException("Tipo de atención no encontrado.");
        var error = CommonRules.ValidateRequired(request.Description, "La descripción", 100);
        if (error is not null) throw new ValidationException("description", error);
        type.Description = request.Description.Trim();
        await _db.SaveChangesAsync(ct);
        return new CatalogItemDto(type.AttentionTypeId, type.Description);
    }

    public async Task DeleteAttentionTypeAsync(string id, CancellationToken ct = default)
    {
        var type = await _db.AttentionTypes.FirstOrDefaultAsync(a => a.AttentionTypeId == id, ct)
                   ?? throw new NotFoundException("Tipo de atención no encontrado.");
        if (id is AttentionTypes.CustomerService or AttentionTypes.Hiring or AttentionTypes.ServiceChange
            or AttentionTypes.PaymentMethodChange or AttentionTypes.Cancellation or AttentionTypes.Payment)
            throw new BusinessRuleException("Los tipos de atención del sistema no pueden eliminarse.");
        type.IsDeleted = true;
        await _db.SaveChangesAsync(ct);
    }
}

public class MenuAppService
{
    private readonly IAppDbContext _db;

    public MenuAppService(IAppDbContext db) => _db = db;

    /// <summary>Menú del rol obtenido desde la base de datos.</summary>
    public async Task<IReadOnlyList<MenuItemDto>> ForRoleAsync(string roleName, CancellationToken ct = default) =>
        await _db.RolMenus.AsNoTracking()
            .Where(rm => rm.Rol!.RolName == roleName && rm.Menu!.Active)
            .OrderBy(rm => rm.Menu!.MenuOrder)
            .Select(rm => new MenuItemDto(rm.MenuId, rm.Menu!.Title, rm.Menu.Route, rm.Menu.Icon, rm.Menu.MenuOrder))
            .ToListAsync(ct);
}

internal static class DbUpdateExceptionExtensions
{
    /// <summary>Violación de índice único de SQL Server (2601 / 2627) detectada por el mensaje del proveedor.</summary>
    public static bool IsUniqueViolation(this DbUpdateException ex) =>
        ex.InnerException?.Message.Contains("UNIQUE", StringComparison.OrdinalIgnoreCase) == true
        || ex.InnerException?.Message.Contains("duplicate", StringComparison.OrdinalIgnoreCase) == true;
}
