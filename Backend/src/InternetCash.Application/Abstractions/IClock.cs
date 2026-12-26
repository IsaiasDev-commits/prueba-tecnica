namespace InternetCash.Application.Abstractions;

/// <summary>Reloj del negocio: fechas en UTC y "día" según la zona horaria configurada.</summary>
public interface IClock
{
    DateTime UtcNow { get; }
    DateOnly Today { get; }
    /// <summary>Rango UTC [inicio, fin) del día de negocio indicado.</summary>
    (DateTime From, DateTime To) DayRangeUtc(DateOnly day);
    (DateTime From, DateTime To) RangeUtc(DateOnly from, DateOnly to);
    /// <summary>Fecha y hora de la zona del negocio para una marca UTC (comprobantes y exportaciones).</summary>
    DateTime ToLocal(DateTime utc);
}
