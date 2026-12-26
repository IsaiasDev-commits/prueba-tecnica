namespace InternetCash.Application.Dtos.Auth;

public record ResetPasswordRequest(string Token, string NewPassword);
