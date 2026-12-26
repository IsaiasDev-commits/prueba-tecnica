namespace InternetCash.Application.Dtos.Attentions;

public record AttentionDto(
    int AttentionId, int TurnId, string TurnDescription, int ClientId, string ClientName,
    string AttentionTypeId, string AttentionTypeDescription, string AttentionStatusId,
    int UserCashierId, string CashierUsername, DateTime AttentionDate, string? Detail);
