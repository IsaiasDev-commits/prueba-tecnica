using InternetCash.Application.Abstractions;
using InternetCash.Domain;

namespace InternetCash.Tests;

public class TestCurrentUser : ICurrentUser
{
    public int UserId { get; set; }
    public string Role { get; set; } = Roles.Admin;
    public Guid SessionId { get; set; } = Guid.NewGuid();
    public string? IpAddress => "127.0.0.1";
    public bool IsInRole(string role) => Role == role;
}
