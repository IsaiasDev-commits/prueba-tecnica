namespace InternetCash.Application.Dtos.Contracts;

public record CancelContractRequest(int TurnId, string? Reason);
