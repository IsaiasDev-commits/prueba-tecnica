namespace InternetCash.Application.Dtos.Attentions;

public record CreateAttentionRequest(int TurnId, int ClientId, string? Detail);
