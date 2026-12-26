using InternetCash.Domain.Exceptions;
using Microsoft.AspNetCore.Mvc.Filters;

namespace InternetCash.Api.Infrastructure;

/// <summary>
/// Rechaza con 413 y un mensaje claro un archivo demasiado grande, antes de leerlo. Sin esto, superar el límite de la
/// petición producía un 400 genérico ("La solicitud contiene datos inválidos").
/// </summary>
internal sealed class BulkUploadLimitAttribute : Attribute, IResourceFilter
{
    public void OnResourceExecuting(ResourceExecutingContext context)
    {
        if (context.HttpContext.Request.ContentLength > BulkFile.RequestLimitBytes)
            throw new FileTooLargeException(BulkFile.MaxSizeBytes);
    }

    public void OnResourceExecuted(ResourceExecutedContext context) { }
}
