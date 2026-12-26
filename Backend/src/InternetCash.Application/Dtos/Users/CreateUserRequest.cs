namespace InternetCash.Application.Dtos.Users;

public record CreateUserRequest(string Username, string FullName, string Email, string Password, int RolId);
