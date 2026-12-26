namespace InternetCash.Application.Dtos.Reporting;

/// <summary>Ingresos de una caja. <c>CashId</c> null agrupa los pagos sin sesión de caja (registrados antes de existir las sesiones de caja).</summary>
public record IncomeByCashDto(int? CashId, string CashDescription, int Count, decimal Amount, decimal CashAmount);
