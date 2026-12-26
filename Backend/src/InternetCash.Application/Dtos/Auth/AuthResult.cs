namespace InternetCash.Application.Dtos.Auth;

/// <summary>
/// Resultado de iniciar o renovar la sesión. <see cref="RefreshToken"/> viaja solo en una cookie HttpOnly,
/// nunca en el cuerpo de la respuesta.
/// </summary>
public record AuthResult(LoginResponse Response, string RefreshToken, DateTime RefreshExpiresAt);
