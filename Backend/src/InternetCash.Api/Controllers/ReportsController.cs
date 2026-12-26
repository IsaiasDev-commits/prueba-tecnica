using InternetCash.Application.Dtos.Reporting;
using InternetCash.Application.Services;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

/// <summary>Reportes de supervisión (administrador y gestor).</summary>
[ApiController]
[Route("api/reports")]
[Authorize(Roles = Roles.AdminOrManager)]
public class ReportsController : ControllerBase
{
    private readonly ReportAppService _reports;
    private readonly ReportExportAppService _exports;

    public ReportsController(ReportAppService reports, ReportExportAppService exports)
    {
        _reports = reports;
        _exports = exports;
    }

    /// <summary>Ingresos de un día (hoy si no se indica <c>date</c>) por caja, cajero y forma de pago, sin anulados.</summary>
    [HttpGet("daily-income")]
    public Task<DailyIncomeDto> DailyIncome([FromQuery] DateOnly? date, CancellationToken ct) => _reports.DailyIncomeAsync(date, ct);

    /// <summary>Pagos (incluidos los anulados) de un rango de días, en CSV o XLSX (<c>format</c>). Rango máximo: 93 días.</summary>
    [HttpGet("payments")]
    public async Task<IActionResult> Payments([FromQuery] ReportExportQuery query, CancellationToken ct) =>
        Download(await _exports.PaymentsAsync(query, ct));

    /// <summary>Turnos de un rango de días, en CSV o XLSX (<c>format</c>). Rango máximo: 93 días.</summary>
    [HttpGet("turns")]
    public async Task<IActionResult> Turns([FromQuery] ReportExportQuery query, CancellationToken ct) =>
        Download(await _exports.TurnsAsync(query, ct));

    /// <summary>El archivo temporal se libera (y se borra) al terminar la respuesta.</summary>
    private FileStreamResult Download(ExportFile file) => File(file.Content, file.ContentType, file.FileName);
}
