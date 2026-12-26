using InternetCash.Application.Abstractions;
using InternetCash.Domain.Exceptions;
using InternetCash.Infrastructure.Services.Security;

namespace InternetCash.Api.Infrastructure;

/// <summary>Usuario autenticado obtenido de los claims del JWT.</summary>
public class CurrentUser : ICurrentUser
{
    private readonly IHttpContextAccessor _accessor;

    public CurrentUser(IHttpContextAccessor accessor) => _accessor = accessor;

    private System.Security.Claims.ClaimsPrincipal? Principal => _accessor.HttpContext?.User;

    public int UserId => int.TryParse(Principal?.FindFirst(AppClaims.UserId)?.Value, out var id)
        ? id
        : throw new UnauthorizedException("Usuario no autenticado.");

    public string Role => Principal?.FindFirst(AppClaims.Role)?.Value ?? string.Empty;

    public Guid SessionId => Guid.TryParse(Principal?.FindFirst(AppClaims.SessionId)?.Value, out var id) ? id : Guid.Empty;

    public string? IpAddress => _accessor.HttpContext?.Connection.RemoteIpAddress?.ToString();

    public bool IsInRole(string role) => string.Equals(Role, role, StringComparison.OrdinalIgnoreCase);
}
