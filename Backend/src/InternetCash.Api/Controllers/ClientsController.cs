using InternetCash.Api.Infrastructure;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Clients;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Dtos.Imports;
using InternetCash.Application.Imports;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/clients")]
[Authorize]
public class ClientsController : ControllerBase
{
    private readonly ClientAppService _clients;

    private readonly ClientHistoryAppService _history;

    public ClientsController(ClientAppService clients, ClientHistoryAppService history)
    {
        _clients = clients;
        _history = history;
    }

    [HttpGet]
    [Authorize(Roles = Roles.CashierOrAdmin)]
    public Task<PagedResult<ClientDto>> List([FromQuery] string? search, [FromQuery] bool? active, CancellationToken ct,
        [FromQuery] int page = 1, [FromQuery] int pageSize = Paging.DefaultPageSize) => _clients.ListAsync(search, active, page, pageSize, ct);

    [HttpGet("{id:int}")]
    [Authorize(Roles = Roles.CashierOrAdmin)]
    public Task<ClientDto> Get(int id, CancellationToken ct) => _clients.GetAsync(id, ct);

    /// <summary>Historial del cliente (contratos, pagos, anulaciones y atenciones), del más reciente al más antiguo.</summary>
    [HttpGet("{id:int}/history")]
    [Authorize(Roles = Roles.CashierOrAdmin)]
    public Task<PagedResult<ClientHistoryEventDto>> History(int id, CancellationToken ct, [FromQuery] int page = 1,
        [FromQuery] int pageSize = Paging.DefaultPageSize) => _history.HistoryAsync(id, page, pageSize, ct);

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

    /// <summary>
    /// Carga masiva (.xlsx o .csv) con columnas nombres, apellidos, identificacion, correo, telefono, direccion y
    /// referencia (o name, lastname, identification, email, phonenumber, address, referenceaddress). Se procesa en
    /// segundo plano: responde 202 con el trabajo, que se consulta en /api/imports/{id}.
    /// </summary>
    [HttpPost("bulk")]
    [EnableRateLimiting(RateLimitPolicies.BulkUpload)]
    [Authorize(Roles = Roles.Cashier)]
    [Consumes("multipart/form-data")]
    [BulkUploadLimit]
    [RequestSizeLimit(BulkFile.RequestLimitBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = BulkFile.RequestLimitBytes)]
    [ProducesResponseType<ImportJobDto>(StatusCodes.Status202Accepted)]
    [ProducesResponseType<ImportJobDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<ImportJobDto>> Bulk(IFormFile? file, [FromServices] ImportAppService imports, CancellationToken ct)
    {
        await using var stream = BulkFile.Open(file);
        return BulkFile.Result(await imports.EnqueueAsync(ImportKinds.Clients, stream, file!.FileName, ct));
    }
}
