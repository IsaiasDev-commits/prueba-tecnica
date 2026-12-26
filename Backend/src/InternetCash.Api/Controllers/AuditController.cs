using InternetCash.Application.Dtos.Audit;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/audit")]
[Authorize(Roles = Roles.Admin)]
public class AuditController : ControllerBase
{
    private readonly AuditAppService _audit;

    public AuditController(AuditAppService audit) => _audit = audit;

    /// <summary>Registro de auditoría, del más reciente al más antiguo. Fechas en UTC; <c>to</c> es exclusivo.</summary>
    [HttpGet]
    public Task<PagedResult<AuditLogDto>> Search([FromQuery] AuditQuery query, CancellationToken ct) =>
        _audit.SearchAsync(query, ct);

    /// <summary>Acciones que puede registrar la auditoría (para filtrar).</summary>
    [HttpGet("actions")]
    public IReadOnlyList<string> Actions() => AuditActions.All;
}
