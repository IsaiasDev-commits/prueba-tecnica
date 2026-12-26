using InternetCash.Application.Dtos.Users;

namespace InternetCash.Application.Dtos.Auth;

public record LoginResponse(string Token, DateTime ExpiresAt, UserDto User);
