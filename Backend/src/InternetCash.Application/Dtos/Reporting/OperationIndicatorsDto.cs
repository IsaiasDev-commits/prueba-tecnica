namespace InternetCash.Application.Dtos.Reporting;

public record OperationIndicatorsDto(
    DateOnly From, DateOnly To,
    IReadOnlyList<CashIndicatorDto> Cashes,
    IReadOnlyList<CashierIndicatorDto> Cashiers,
    IReadOnlyList<ManagerIndicatorDto> Managers,
    IReadOnlyList<CountItem> TurnsByType,
    IReadOnlyList<DailyActivityDto> Daily);
