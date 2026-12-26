namespace InternetCash.Application.Dtos.Clients;

public record ClientRequest(
    string Name, string LastName, string Identification, string Email,
    string PhoneNumber, string Address, string ReferenceAddress);
