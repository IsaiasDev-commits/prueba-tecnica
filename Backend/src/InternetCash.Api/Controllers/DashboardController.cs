using InternetCash.Application.Dtos.Reporting;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/dashboard")]
[Authorize(Roles = Roles.Admin)]
public class DashboardController : ControllerBase
{
    private readonly DashboardAppService _dashboard;

    public DashboardController(DashboardAppService dashboard) => _dashboard = dashboard;

    [HttpGet("users")]
    public Task<UserIndicatorsDto> Users(CancellationToken ct) => _dashboard.UsersAsync(ct);

    [HttpGet("operations")]
    public Task<OperationIndicatorsDto> Operations([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken ct) =>
        _dashboard.OperationsAsync(from, to, ct);
}
