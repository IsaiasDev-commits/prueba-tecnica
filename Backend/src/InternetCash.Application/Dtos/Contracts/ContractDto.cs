namespace InternetCash.Application.Dtos.Contracts;

public record ContractDto(
    int ContractId, DateTime StartDate, DateTime EndDate,
    int ServiceId, string ServiceName, int SpeedMbps, decimal Price,
    string StatusId, string StatusDescription,
    int ClientId, string ClientName, string ClientIdentification,
    int MethodPaymentId, string MethodPaymentDescription,
    int? PreviousContractId, DateTime CreationDate);
