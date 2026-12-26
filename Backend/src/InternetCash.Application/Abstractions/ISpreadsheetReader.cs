namespace InternetCash.Application.Abstractions;

/// <summary>
/// Lee archivos .xlsx o .csv de forma progresiva (sin cargar el archivo completo). Las cabeceras se normalizan en
/// minúsculas, sin tildes, espacios ni guiones bajos.
/// </summary>
public interface ISpreadsheetReader
{
    /// <summary>Comprueba extensión, firma del contenido y, en .xlsx, límites de descompresión. Deja el flujo al inicio.</summary>
    void Validate(Stream content, string fileName);

    /// <summary>Cabeceras de la primera fila no vacía.</summary>
    IReadOnlyList<string> ReadHeaders(Stream content, string fileName);

    /// <summary>Filas de datos en orden, omitiendo las vacías. El flujo debe permitir búsqueda (.xlsx).</summary>
    IEnumerable<SpreadsheetRow> ReadRows(Stream content, string fileName);
}
