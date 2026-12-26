namespace InternetCash.Application.Dtos.Reporting;

public record CashIndicatorDto(
    int CashId, string CashDescription, bool Active, int AssignedUsers, string? CurrentOperator,
    int TurnsCreated, int TurnsAttended, int TurnsPending, int TurnsCancelled);
