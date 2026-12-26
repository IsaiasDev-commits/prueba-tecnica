namespace InternetCash.Application.Abstractions;

/// <summary>Fila de datos de una hoja: número de fila real del archivo y valores por cabecera normalizada.</summary>
public sealed record SpreadsheetRow(int RowNumber, IReadOnlyDictionary<string, string> Values);
