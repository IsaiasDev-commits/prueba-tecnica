using InternetCash.Application.Dtos;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/users")]
[Authorize(Roles = Roles.AdminOrManager)]
public class UsersController : ControllerBase
{
    private readonly UserAppService _users;

    public UsersController(UserAppService users) => _users = users;

    [HttpGet]
    public Task<IReadOnlyList<UserDto>> List([FromQuery] int? rolId, [FromQuery] string? statusId, [FromQuery] string? search,
        CancellationToken ct) => _users.ListAsync(new UserFilter(rolId, statusId, search), ct);

    /// <summary>Pendientes de aprobación (admin: todos; gestor: los creados por él).</summary>
    [HttpGet("pending")]
    public Task<IReadOnlyList<UserDto>> Pending(CancellationToken ct) => _users.PendingAsync(ct);

    [HttpGet("{id:int}")]
    public Task<UserDto> Get(int id, CancellationToken ct) => _users.GetAsync(id, ct);

    /// <summary>Registro de usuarios. Admin: quedan activos. Gestor: quedan pendientes de aprobación.</summary>
    [HttpPost]
    public async Task<ActionResult<UserDto>> Create(CreateUserRequest request, CancellationToken ct)
    {
        var user = await _users.CreateAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = user.UserId }, user);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = Roles.Admin)]
    public Task<UserDto> Update(int id, UpdateUserRequest request, CancellationToken ct) => _users.UpdateAsync(id, request, ct);

    [HttpPatch("{id:int}/status")]
    [Authorize(Roles = Roles.Admin)]
    public Task<UserDto> ChangeStatus(int id, ChangeUserStatusRequest request, CancellationToken ct) =>
        _users.ChangeStatusAsync(id, request, ct);

    [HttpPost("{id:int}/approve")]
    [Authorize(Roles = Roles.Admin)]
    public Task<UserDto> Approve(int id, CancellationToken ct) => _users.ApproveAsync(id, ct);

    [HttpPost("{id:int}/reject")]
    [Authorize(Roles = Roles.Admin)]
    public async Task<IActionResult> Reject(int id, CancellationToken ct)
    {
        await _users.RejectAsync(id, ct);
        return NoContent();
    }

    /// <summary>Eliminación lógica.</summary>
    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Admin)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _users.DeleteAsync(id, ct);
        return NoContent();
    }

    /// <summary>Carga masiva (.xlsx o .csv) con columnas: username, fullname, email, password, rol.</summary>
    [HttpPost("bulk")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(5 * 1024 * 1024)]
    public async Task<BulkResult> Bulk(IFormFile? file, CancellationToken ct)
    {
        await using var stream = BulkFile.Open(file);
        return await _users.BulkCreateAsync(stream, file!.FileName, ct);
    }
}

[ApiController]
[Route("api/clients")]
[Authorize]
public class ClientsController : ControllerBase
{
    private readonly ClientAppService _clients;

    public ClientsController(ClientAppService clients) => _clients = clients;

    [HttpGet]
    [Authorize(Roles = Roles.Cashier + "," + Roles.Admin)]
    public Task<IReadOnlyList<ClientDto>> List([FromQuery] string? search, [FromQuery] bool? active, CancellationToken ct) =>
        _clients.ListAsync(search, active, ct);

    [HttpGet("{id:int}")]
    [Authorize(Roles = Roles.Cashier + "," + Roles.Admin)]
    public Task<ClientDto> Get(int id, CancellationToken ct) => _clients.GetAsync(id, ct);

    /// <summary>Búsqueda de un cliente registrado por su identificación.</summary>
    [HttpGet("by-identification/{identification}")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<ClientDto> ByIdentification(string identification, CancellationToken ct) =>
        _clients.GetByIdentificationAsync(identification, ct);

    [HttpPost]
    [Authorize(Roles = Roles.Cashier)]
    public async Task<ActionResult<ClientDto>> Create(ClientRequest request, CancellationToken ct)
    {
        var client = await _clients.CreateAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = client.ClientId }, client);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<ClientDto> Update(int id, ClientRequest request, CancellationToken ct) => _clients.UpdateAsync(id, request, ct);

    [HttpPatch("{id:int}/status")]
    [Authorize(Roles = Roles.Cashier)]
    public Task<ClientDto> ChangeStatus(int id, ChangeActiveRequest request, CancellationToken ct) =>
        _clients.ChangeActiveAsync(id, request.Active, ct);

    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Cashier)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _clients.DeleteAsync(id, ct);
        return NoContent();
    }

    /// <summary>Carga masiva (.xlsx o .csv) con columnas: name, lastname, identification, email, phonenumber, address, referenceaddress.</summary>
    [HttpPost("bulk")]
    [Authorize(Roles = Roles.Cashier)]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(5 * 1024 * 1024)]
    public async Task<BulkResult> Bulk(IFormFile? file, CancellationToken ct)
    {
        await using var stream = BulkFile.Open(file);
        return await _clients.BulkCreateAsync(stream, file!.FileName, ct);
    }
}

/// <summary>Archivo de carga masiva (campo multipart "file"): sin archivo la petición es inválida (400), no un error interno.</summary>
internal static class BulkFile
{
    public static Stream Open(IFormFile? file) =>
        file is null
            ? throw new InternetCash.Domain.Exceptions.ValidationException("file", "Adjunte un archivo .xlsx o .csv en el campo 'file'.")
            : file.OpenReadStream();
}
