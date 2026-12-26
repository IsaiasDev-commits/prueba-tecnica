namespace InternetCash.Application.Abstractions;

/// <summary>Almacén temporal de los archivos de importación (se borran al terminar el trabajo).</summary>
public interface IImportFileStore
{
    /// <summary>Copia el contenido calculando su SHA-256 en la misma pasada.</summary>
    Task<StoredImportFile> SaveAsync(Stream content, string extension, CancellationToken ct);
    Stream Open(string storedFileName);
    void Delete(string? storedFileName);
    /// <summary>Archivos presentes en el almacén y su última escritura (para limpiar los huérfanos).</summary>
    IEnumerable<(string StoredFileName, DateTime LastWriteUtc)> List();
}
