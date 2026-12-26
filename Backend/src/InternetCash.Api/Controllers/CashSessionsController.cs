using InternetCash.Application.Dtos.Cashes;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

/// <summary>Historial de sesiones de caja y sus arqueos (supervisión).</summary>
[ApiController]
[Route("api/cash-sessions")]
[Authorize(Roles = Roles.AdminOrManager)]
public class CashSessionsController : ControllerBase
{
    private readonly CashSessionAppService _sessions;

    public CashSessionsController(CashSessionAppService sessions) => _sessions = sessions;

    /// <summary>Sesiones de la más reciente a la más antigua. <c>from</c>/<c>to</c>: días de la apertura (inclusive).</summary>
    [HttpGet]
    public Task<PagedResult<CashSessionSummaryDto>> Search([FromQuery] CashSessionQuery query, CancellationToken ct) =>
        _sessions.SearchAsync(query, ct);

    [HttpGet("{id:int}")]
    public Task<CashSessionSummaryDto> Get(int id, CancellationToken ct) => _sessions.GetAsync(id, ct);
}
