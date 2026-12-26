using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Clients;
using InternetCash.Application.Dtos.Common;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

public class ClientAppService
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUser _current;
    private readonly IClock _clock;

    public ClientAppService(IAppDbContext db, ICurrentUser current, IClock clock)
    {
        _db = db;
        _current = current;
        _clock = clock;
    }

    /// <summary>
    /// Listado paginado. Una búsqueda solo de dígitos es un prefijo de identificación (usa su índice único); otra
    /// búsqueda se aplica a nombre, apellido y correo.
    /// </summary>
    public async Task<PagedResult<ClientDto>> ListAsync(string? search, bool? active, int page = 1, int pageSize = Paging.DefaultPageSize,
        CancellationToken ct = default)
    {
        Paging.EnsureValid(page, pageSize);
        var query = _db.Clients.AsNoTracking();
        if (active is { } a) query = query.Where(c => c.Active == a);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim();
            query = s.All(char.IsAsciiDigit)
                ? query.Where(c => c.Identification.StartsWith(s))
                : query.Where(c => EF.Property<string>(c, ShadowProperties.ClientSearchText).Contains(s.ToUpperInvariant()));
        }
        return await query.OrderBy(c => c.LastName).ThenBy(c => c.Name).ThenBy(c => c.ClientId).ToDto().ToPageAsync(page, pageSize, ct);
    }

    public async Task<ClientDto> GetAsync(int id, CancellationToken ct = default) =>
        await _db.Clients.Where(c => c.ClientId == id).ToDto().FirstOrDefaultAsync(ct)
        ?? throw new NotFoundException("Cliente no encontrado.");

    public async Task<ClientDto> GetByIdentificationAsync(string identification, CancellationToken ct = default)
    {
        var error = ClientRules.ValidateIdentification(identification);
        if (error is not null) throw new ValidationException("identification", error);
        return await _db.Clients.Where(c => c.Identification == identification).ToDto().FirstOrDefaultAsync(ct)
               ?? throw new NotFoundException("No existe un cliente registrado con esa identificación.");
    }

    public async Task<ClientDto> CreateAsync(ClientRequest request, CancellationToken ct = default)
    {
        var client = await BuildAsync(request, null, ct);
        _db.Clients.Add(client);
        await _db.SaveUniqueAsync(ClientValidation.DuplicateIdentification, ct);
        return await GetAsync(client.ClientId, ct);
    }

    public async Task<ClientDto> UpdateAsync(int id, ClientRequest request, CancellationToken ct = default)
    {
        var client = await _db.Clients.FirstOrDefaultAsync(c => c.ClientId == id, ct)
                     ?? throw new NotFoundException("Cliente no encontrado.");
        var data = await BuildAsync(request, id, ct);
        client.Name = data.Name;
        client.LastName = data.LastName;
        client.Identification = data.Identification;
        client.Email = data.Email;
        client.PhoneNumber = data.PhoneNumber;
        client.Address = data.Address;
        client.ReferenceAddress = data.ReferenceAddress;
        await _db.SaveUniqueAsync(ClientValidation.DuplicateIdentification, ct);
        return await GetAsync(id, ct);
    }

    public async Task<ClientDto> ChangeActiveAsync(int id, bool active, CancellationToken ct = default)
    {
        var client = await _db.Clients.FirstOrDefaultAsync(c => c.ClientId == id, ct)
                     ?? throw new NotFoundException("Cliente no encontrado.");
        client.Active = active;
        await _db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task DeleteAsync(int id, CancellationToken ct = default)
    {
        var client = await _db.Clients.FirstOrDefaultAsync(c => c.ClientId == id, ct)
                     ?? throw new NotFoundException("Cliente no encontrado.");
        if (await _db.Contracts.AnyAsync(c => c.ClientId == id && ContractStatuses.ActiveStatuses.Contains(c.StatusId), ct))
            throw new BusinessRuleException("El cliente tiene contratos vigentes; cancélelos antes de eliminarlo.");
        client.IsDeleted = true;
        client.Active = false;
        await _db.SaveChangesAsync(ct);
    }

    /// <summary>Carga masiva. Columnas: name, lastname, identification, email, phonenumber, address, referenceaddress.</summary>
    private async Task<Client> BuildAsync(ClientRequest r, int? currentId, CancellationToken ct)
    {
        var errors = ClientValidation.Validate(r);
        var identification = r.Identification?.Trim() ?? string.Empty;
        if (!errors.HasErrors &&
            await _db.Clients.IgnoreQueryFilters().AnyAsync(c => c.Identification == identification && c.ClientId != currentId, ct))
            errors.Add("identification", ClientValidation.DuplicateIdentification);
        errors.ThrowIfAny();
        return ClientValidation.Create(r, _current.UserId, _clock.UtcNow);
    }
}
