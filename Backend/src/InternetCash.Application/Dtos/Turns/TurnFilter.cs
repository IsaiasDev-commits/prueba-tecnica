namespace InternetCash.Application.Dtos.Turns;

public record TurnFilter(int? CashId, DateOnly? Date, string? StatusId, bool OnlyMine);
