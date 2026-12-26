namespace InternetCash.Application.Abstractions;

/// <summary>Columnas de la base sin propiedad en el dominio, consultables con <c>EF.Property</c>.</summary>
public static class ShadowProperties
{
    /// <summary>
    /// Cliente: nombre, apellido y correo en mayúsculas con intercalación binaria (columna calculada persistida). Buscar
    /// con <c>Contains(texto.ToUpperInvariant())</c> mantiene el criterio de la intercalación CI_AS (sin distinguir
    /// mayúsculas, distinguiendo tildes) y es unas 30 veces más rápido (docs/evidence/phase6).
    /// </summary>
    public const string ClientSearchText = "SearchText";
}
