namespace InternetCash.Application.Abstractions;

/// <summary>Cargas masivas (sección <c>Imports</c>).</summary>
public class ImportOptions
{
    public const string Section = "Imports";

    /// <summary>Carpeta del almacén temporal de archivos; vacío = carpeta temporal del sistema.</summary>
    public string StoragePath { get; set; } = string.Empty;
    public int MaxRows { get; set; } = 100_000;
    /// <summary>Filas por transacción: cada lote se confirma con su avance (punto de reanudación).</summary>
    public int BatchSize { get; set; } = 500;
    /// <summary>Trabajos procesados a la vez.</summary>
    public int Workers { get; set; } = 2;
    /// <summary>Un trabajo "en curso" sin latido durante este tiempo se considera abandonado y se retoma.</summary>
    public int StaleAfterSeconds { get; set; } = 120;
    public int MaxAttempts { get; set; } = 3;
    /// <summary>Vigencia del enlace de invitación para establecer la contraseña.</summary>
    public int InvitationHours { get; set; } = 72;
    public int InvitationMaxAttempts { get; set; } = 5;
    /// <summary>Días que se conservan los trabajos terminados (y sus filas rechazadas); 0 = sin límite.</summary>
    public int RetentionDays { get; set; } = 90;
}
