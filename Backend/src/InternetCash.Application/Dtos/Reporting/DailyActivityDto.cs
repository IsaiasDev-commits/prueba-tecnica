namespace InternetCash.Application.Dtos.Reporting;

/// <summary>Actividad de un día de negocio: turnos asignados y monto cobrado (pagos no anulados).</summary>
public record DailyActivityDto(DateOnly Date, int Turns, decimal PaymentsAmount);
