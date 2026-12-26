using InternetCash.Application.Dtos.Reporting;
using InternetCash.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

[ApiController]
[Route("api/home")]
[Authorize]
public class HomeController : ControllerBase
{
    private readonly HomeAppService _home;

    public HomeController(HomeAppService home) => _home = home;

    [HttpGet("summary")]
    public Task<HomeSummaryDto> Summary(CancellationToken ct) => _home.SummaryAsync(ct);
}
