namespace InternetCash.Application.Dtos.Reporting;

public record IncomeByCashierDto(int UserId, string Username, string FullName, int Count, decimal Amount, decimal CashAmount);
