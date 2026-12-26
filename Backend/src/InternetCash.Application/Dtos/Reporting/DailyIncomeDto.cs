using InternetCash.Application.Dtos.Cashes;

namespace InternetCash.Application.Dtos.Reporting;

/// <summary>
/// Ingresos de un día de negocio (zona configurada) sin pagos anulados, agrupados por caja, cajero y forma de pago.
/// Los anulados se informan aparte para que el supervisor vea que existieron.
/// </summary>
public record DailyIncomeDto(
    DateOnly Date, int PaymentsCount, decimal Total,
    IReadOnlyList<IncomeByCashDto> ByCash, IReadOnlyList<IncomeByCashierDto> ByCashier, IReadOnlyList<MethodTotalDto> ByMethod,
    int VoidedCount, decimal VoidedAmount);
