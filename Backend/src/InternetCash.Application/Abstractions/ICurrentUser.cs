namespace InternetCash.Application.Abstractions;

/// <summary>Usuario autenticado en la petición actual.</summary>
public interface ICurrentUser
{
    int UserId { get; }
    string Role { get; }
    Guid SessionId { get; }
    string? IpAddress { get; }
    bool IsInRole(string role);
}
