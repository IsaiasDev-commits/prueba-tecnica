using InternetCash.Application.Dtos.Imports;
using InternetCash.Domain.Exceptions;
using Microsoft.AspNetCore.Mvc;

namespace InternetCash.Api.Infrastructure;

/// <summary>Archivo de carga masiva (campo multipart "file").</summary>
internal static class BulkFile
{
    /// <summary>Tamaño máximo del archivo (50 MB: ~100 000 filas de clientes en CSV ocupan ~16 MB).</summary>
    public const long MaxSizeBytes = 50 * 1024 * 1024;
    /// <summary>Límite de la petición completa: el archivo más el envoltorio multipart.</summary>
    public const long RequestLimitBytes = MaxSizeBytes + 64 * 1024;

    /// <summary>Sin archivo la petición es inválida (400), no un error interno.</summary>
    public static Stream Open(IFormFile? file) =>
        file is null
            ? throw new ValidationException("file", "Adjunte un archivo .xlsx o .csv en el campo 'file'.")
            : file.Length > MaxSizeBytes ? throw new FileTooLargeException(MaxSizeBytes) : file.OpenReadStream();

    /// <summary>202 con la ubicación del trabajo nuevo; 200 si ese mismo archivo ya estaba cargado.</summary>
    public static ActionResult<ImportJobDto> Result(EnqueueResult result) =>
        result.Created
            ? new AcceptedResult($"/api/imports/{result.Job.Id}", result.Job)
            : new OkObjectResult(result.Job);
}
