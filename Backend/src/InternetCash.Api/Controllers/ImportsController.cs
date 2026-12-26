using System.Text;
using InternetCash.Application.Dtos.Common;
using InternetCash.Application.Dtos.Imports;
using InternetCash.Application.Imports;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Controllers;

/// <summary>Estado y errores de las cargas masivas. Cada usuario ve las suyas; el administrador, todas.</summary>
[ApiController]
[Route("api/imports")]
[Authorize]
public class ImportsController(ImportAppService imports) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<ImportJobDto>> List([FromQuery] string? kind, CancellationToken ct, [FromQuery] int page = 1, [FromQuery] int pageSize = 20) =>
        imports.ListAsync(kind, page, pageSize, ct);

    [HttpGet("{id:guid}")]
    public Task<ImportJobDto> Get(Guid id, CancellationToken ct) => imports.GetAsync(id, ct);

    [HttpGet("{id:guid}/errors")]
    public Task<PagedResult<ImportErrorDto>> Errors(Guid id, CancellationToken ct, [FromQuery] int page = 1, [FromQuery] int pageSize = 50) =>
        imports.ErrorsAsync(id, page, pageSize, ct);

    /// <summary>Reporte de errores en CSV (separador punto y coma, UTF-8 con BOM para Excel).</summary>
    [HttpGet("{id:guid}/errors.csv")]
    [Produces("text/csv")]
    public async Task ErrorsCsv(Guid id, CancellationToken ct)
    {
        await using var lines = imports.ErrorsCsvAsync(id, ct).GetAsyncEnumerator(ct);
        var hasFirst = await lines.MoveNextAsync(); // valida existencia y permiso antes de escribir cabeceras
        Response.ContentType = "text/csv; charset=utf-8";
        Response.Headers.ContentDisposition = $"attachment; filename=\"errores-importacion-{id:N}.csv\"";
        await using var writer = new StreamWriter(Response.Body, new UTF8Encoding(encoderShouldEmitUTF8Identifier: true));
        while (hasFirst)
        {
            await writer.WriteLineAsync(lines.Current);
            hasFirst = await lines.MoveNextAsync();
        }
    }
}
