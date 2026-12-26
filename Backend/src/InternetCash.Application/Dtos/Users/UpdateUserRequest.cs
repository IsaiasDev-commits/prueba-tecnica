namespace InternetCash.Application.Dtos.Users;

public record UpdateUserRequest(string Username, string FullName, string Email, int RolId, string? Password);
