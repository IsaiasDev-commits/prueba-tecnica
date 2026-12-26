using InternetCash.Api.Infrastructure;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Dtos.Imports;
using InternetCash.Application.Dtos.Users;
using InternetCash.Application.Imports;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/users")]
[Authorize(Roles = Roles.AdminOrManager)]
public class UsersController : ControllerBase
{
    private readonly UserAppService _users;

    public UsersController(UserAppService users) => _users = users;

    [HttpGet]
    public Task<PagedResult<UserDto>> List([FromQuery] int? rolId, [FromQuery] string? statusId, [FromQuery] string? search,
        CancellationToken ct, [FromQuery] int page = 1, [FromQuery] int pageSize = Paging.DefaultPageSize) => _users.ListAsync(new UserFilter(rolId, statusId, search), page, pageSize, ct);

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

    /// <summary>
    /// Carga masiva (.xlsx o .csv) con columnas username, fullname, email y rol (GESTOR o CAJERO). Sin contraseñas:
    /// cada usuario recibe un correo para establecer la suya (un archivo con columna de contraseña se rechaza). Se
    /// procesa en segundo plano: responde 202 con el trabajo, que se consulta en /api/imports/{id}.
    /// </summary>
    [HttpPost("bulk")]
    [EnableRateLimiting(RateLimitPolicies.BulkUpload)]
    [Consumes("multipart/form-data")]
    [BulkUploadLimit]
    [RequestSizeLimit(BulkFile.RequestLimitBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = BulkFile.RequestLimitBytes)]
    [ProducesResponseType<ImportJobDto>(StatusCodes.Status202Accepted)]
    [ProducesResponseType<ImportJobDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<ImportJobDto>> Bulk(IFormFile? file, [FromServices] ImportAppService imports, CancellationToken ct)
    {
        await using var stream = BulkFile.Open(file);
        return BulkFile.Result(await imports.EnqueueAsync(ImportKinds.Users, stream, file!.FileName, ct));
    }
}
