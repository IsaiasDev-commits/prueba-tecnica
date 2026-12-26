namespace InternetCash.Application.Abstractions;

/// <summary>Tipo de dato de una columna exportada: decide el formato en CSV y el estilo de celda en XLSX.</summary>
public enum ReportColumnKind { Text, Integer, Money, DateTime, Date }
