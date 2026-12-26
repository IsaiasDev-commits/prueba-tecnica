using System.IdentityModel.Tokens.Jwt;

namespace InternetCash.Infrastructure.Services.Security;

public static class AppClaims
{
    public const string SessionId = "sid";
    public const string Role = "role";
    public const string UserId = JwtRegisteredClaimNames.Sub;
    public const string Username = JwtRegisteredClaimNames.UniqueName;
}
