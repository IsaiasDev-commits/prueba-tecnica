namespace InternetCash.Application.Abstractions;

/// <summary>
/// Escribe una tabla (encabezados y filas) en un formato de archivo. Las filas llegan como secuencia asíncrona y se
/// escriben a medida que se leen, sin cargarlas todas en memoria. Devuelve el número de filas de datos escritas.
/// </summary>
public interface ITabularWriter
{
    /// <summary>Identificador del formato en la API (<c>csv</c>, <c>xlsx</c>).</summary>
    string Format { get; }
    string ContentType { get; }
    string Extension { get; }
    Task<int> WriteAsync(Stream output, string title, IReadOnlyList<ReportColumn> columns, IAsyncEnumerable<object?[]> rows,
        CancellationToken ct = default);
}
