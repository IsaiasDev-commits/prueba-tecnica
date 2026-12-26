namespace InternetCash.Application.Dtos.Contracts;

public record CreateContractRequest(int TurnId, int ClientId, int ServiceId, int MethodPaymentId, int? TermMonths);
