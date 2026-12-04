using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos;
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
    private readonly ISpreadsheetReader _reader;
    private readonly IClock _clock;

    public ClientAppService(IAppDbContext db, ICurrentUser current, ISpreadsheetReader reader, IClock clock)
    {
        _db = db;
        _current = current;
        _reader = reader;
        _clock = clock;
    }

    public async Task<IReadOnlyList<ClientDto>> ListAsync(string? search, bool? active, CancellationToken ct = default)
    {
        var query = _db.Clients.AsNoTracking();
        if (active is { } a) query = query.Where(c => c.Active == a);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim();
            query = query.Where(c => c.Identification.Contains(s) || c.Name.Contains(s) || c.LastName.Contains(s) || c.Email.Contains(s));
        }
        return await query.OrderBy(c => c.LastName).ThenBy(c => c.Name).ToDto().ToListAsync(ct);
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
        var client = await BuildAsync(request, null, ct, null);
        _db.Clients.Add(client);
        await SaveUniqueAsync(ct);
        return await GetAsync(client.ClientId, ct);
    }

    public async Task<ClientDto> UpdateAsync(int id, ClientRequest request, CancellationToken ct = default)
    {
        var client = await _db.Clients.FirstOrDefaultAsync(c => c.ClientId == id, ct)
                     ?? throw new NotFoundException("Cliente no encontrado.");
        var data = await BuildAsync(request, id, ct, null);
        client.Name = data.Name;
        client.LastName = data.LastName;
        client.Identification = data.Identification;
        client.Email = data.Email;
        client.PhoneNumber = data.PhoneNumber;
        client.Address = data.Address;
        client.ReferenceAddress = data.ReferenceAddress;
        await SaveUniqueAsync(ct);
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
    public async Task<BulkResult> BulkCreateAsync(Stream content, string fileName, CancellationToken ct = default)
    {
        var rows = _reader.Read(content, fileName);
        if (rows.Count == 0) throw new BusinessRuleException("El archivo no contiene filas de datos.");

        var errors = new List<BulkRowError>();
        var created = new List<Client>();
        var identifications = new HashSet<string>();

        for (var i = 0; i < rows.Count; i++)
        {
            var row = rows[i];
            var request = new ClientRequest(
                Get(row, "name", "nombres"), Get(row, "lastname", "apellidos"), Get(row, "identification", "identificacion"),
                Get(row, "email", "correo"), Get(row, "phonenumber", "telefono"), Get(row, "address", "direccion"),
                Get(row, "referenceaddress", "referencia"));
            try
            {
                var client = await BuildAsync(request, null, ct, identifications);
                created.Add(client);
                identifications.Add(client.Identification);
            }
            catch (ValidationException ex)
            {
                errors.Add(new BulkRowError(i + 2, string.Join(" ", ex.Errors.SelectMany(e => e.Value))));
            }
        }

        if (created.Count > 0)
        {
            _db.Clients.AddRange(created);
            await SaveUniqueAsync(ct);
        }
        return new BulkResult(rows.Count, created.Count, errors);
    }

    private async Task<Client> BuildAsync(ClientRequest r, int? currentId, CancellationToken ct, ISet<string>? pending)
    {
        var errors = new RuleErrors();
        var identification = r.Identification?.Trim() ?? string.Empty;
        errors.AddIf("name", CommonRules.ValidateRequired(r.Name, "El nombre", 50));
        errors.AddIf("lastName", CommonRules.ValidateRequired(r.LastName, "El apellido", 50));
        errors.AddIf("identification", ClientRules.ValidateIdentification(identification));
        errors.AddIf("email", CommonRules.ValidateEmail(r.Email?.Trim(), 120));
        errors.AddIf("phoneNumber", ClientRules.ValidatePhone(r.PhoneNumber?.Trim()));
        errors.AddIf("address", ClientRules.ValidateAddress(r.Address, "La dirección"));
        errors.AddIf("referenceAddress", ClientRules.ValidateAddress(r.ReferenceAddress, "La referencia de la dirección"));

        if (!errors.HasErrors &&
            (pending?.Contains(identification) == true ||
             await _db.Clients.IgnoreQueryFilters().AnyAsync(c => c.Identification == identification && c.ClientId != currentId, ct)))
            errors.Add("identification", "Ya existe un cliente registrado con esa identificación.");
        errors.ThrowIfAny();

        return new Client
        {
            Name = r.Name.Trim(),
            LastName = r.LastName.Trim(),
            Identification = identification,
            Email = r.Email!.Trim(),
            PhoneNumber = r.PhoneNumber!.Trim(),
            Address = r.Address.Trim(),
            ReferenceAddress = r.ReferenceAddress.Trim(),
            Active = true,
            CreationDate = _clock.UtcNow,
            UserCreate = _current.UserId
        };
    }

    private async Task SaveUniqueAsync(CancellationToken ct)
    {
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException?.Message.Contains("UNIQUE", StringComparison.OrdinalIgnoreCase) == true
                                           || ex.InnerException?.Message.Contains("duplicate", StringComparison.OrdinalIgnoreCase) == true)
        {
            throw new ConflictException("Ya existe un cliente registrado con esa identificación.");
        }
    }

    private static string Get(IReadOnlyDictionary<string, string> row, params string[] keys)
    {
        foreach (var k in keys)
            if (row.TryGetValue(k, out var v)) return v.Trim();
        return string.Empty;
    }
}
