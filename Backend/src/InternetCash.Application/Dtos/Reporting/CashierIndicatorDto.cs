namespace InternetCash.Application.Dtos.Reporting;

public record CashierIndicatorDto(
    int UserId, string Username, int TurnsAttended, int Attentions, int ContractsCreated,
    int Payments, decimal PaymentsAmount);
