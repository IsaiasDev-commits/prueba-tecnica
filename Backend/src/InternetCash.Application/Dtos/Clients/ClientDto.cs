namespace InternetCash.Application.Dtos.Clients;

public record ClientDto(
    int ClientId, string Name, string LastName, string Identification, string Email,
    string PhoneNumber, string Address, string ReferenceAddress, bool Active, DateTime CreationDate);
