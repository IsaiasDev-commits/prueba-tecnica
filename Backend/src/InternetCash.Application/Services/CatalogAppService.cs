using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Catalogs;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using InternetCash.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

/// <summary>Catálogos del sistema. Los estados son de solo lectura (dirigen la lógica de negocio).</summary>
public class CatalogAppService
{
    private const string DuplicateMethodPaymentMessage = "Ya existe una forma de pago con esa descripción.";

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
        await _db.SaveUniqueAsync(DuplicateMethodPaymentMessage, ct);
        return new MethodPaymentDto(method.MethodPaymentId, method.Description);
    }

    public async Task<MethodPaymentDto> UpdateMethodPaymentAsync(int id, MethodPaymentRequest request, CancellationToken ct = default)
    {
        var method = await _db.MethodPayments.FirstOrDefaultAsync(m => m.MethodPaymentId == id, ct)
                     ?? throw new NotFoundException("Forma de pago no encontrada.");
        method.Description = await ValidateMethodAsync(request, id, ct);
        await _db.SaveUniqueAsync(DuplicateMethodPaymentMessage, ct);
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

    private async Task<string> ValidateMethodAsync(MethodPaymentRequest request, int? id, CancellationToken ct)
    {
        var error = CommonRules.ValidateRequired(request.Description, "La descripción", FieldLengths.Payments.MethodDescription);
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
        if (!TurnCode.IsValidPrefix(id)) errors.Add("attentionTypeId", "El código debe tener 2 letras mayúsculas (prefijo del turno).");
        errors.AddIf("description", CommonRules.ValidateRequired(request.Description, "La descripción", FieldLengths.Turns.AttentionTypeDescription));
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
        var error = CommonRules.ValidateRequired(request.Description, "La descripción", FieldLengths.Turns.AttentionTypeDescription);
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
