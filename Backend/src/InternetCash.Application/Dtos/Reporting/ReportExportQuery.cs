namespace InternetCash.Application.Dtos.Reporting;

/// <summary>Rango de días de negocio (ambos incluidos; por omisión, hoy) y formato (<c>csv</c> por omisión, o <c>xlsx</c>).</summary>
public record ReportExportQuery(DateOnly? From = null, DateOnly? To = null, string? Format = null);
