using InternetCash.Domain.Entities;

namespace InternetCash.Application.Abstractions;

public interface ITokenService
{
    AccessToken CreateToken(User user, string roleName, Guid sessionId);
}
