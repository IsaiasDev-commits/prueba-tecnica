using InternetCash.Application.Abstractions;

namespace InternetCash.Application.Imports;

/// <summary>Validación y alta de un tipo de carga masiva, lote a lote.</summary>
public interface IImportHandler
{
    string Kind { get; }

    /// <summary>Al encolar: cabeceras obligatorias presentes y ninguna prohibida (p. ej. contraseñas).</summary>
    void CheckHeaders(IReadOnlyCollection<string> headers);

    /// <summary>Al reanudar: registra las claves de una fila ya procesada (duplicados dentro del archivo).</summary>
    void Remember(SpreadsheetRow row, ImportState state);

    /// <summary>
    /// Valida el lote, consulta duplicados en la base de datos con una consulta por tipo de clave y añade las
    /// entidades válidas al contexto (sin guardar).
    /// </summary>
    Task<BatchOutcome> AddBatchAsync(IReadOnlyList<SpreadsheetRow> rows, ImportState state, CancellationToken ct);
}
