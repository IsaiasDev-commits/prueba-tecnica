using InternetCash.Application.Abstractions;

namespace InternetCash.Application.Common;

/// <summary>Lectura de filas de las cargas masivas (cabeceras ya normalizadas por el lector).</summary>
internal static class SpreadsheetRowExtensions
{
    /// <summary>Valor recortado de la primera cabecera presente entre <paramref name="headers"/>; vacío si ninguna existe.</summary>
    public static string Value(this SpreadsheetRow row, params string[] headers)
    {
        foreach (var header in headers)
            if (row.Values.TryGetValue(header, out var value)) return value.Trim();
        return string.Empty;
    }
}
