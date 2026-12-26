namespace InternetCash.Application.Dtos.Turns;

public record TurnDto(
    int TurnId, string Description, DateTime Date, DateOnly TurnDate,
    int CashId, string CashDescription, int UserGestorId, string GestorUsername,
    string AttentionTypeId, string AttentionTypeDescription, string StatusId, string StatusDescription,
    int? UserCashierId, string? CashierUsername, DateTime? CalledAt, DateTime? AttendedAt);
