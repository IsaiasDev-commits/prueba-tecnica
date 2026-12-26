namespace InternetCash.Domain.Entities;

public class UserSession
{
    public Guid SessionId { get; set; }
    public int UserId { get; set; }
    public User? User { get; set; }
    public DateTime StartDate { get; set; }
    public DateTime LastActivity { get; set; }
    public DateTime? EndDate { get; set; }
    public bool Active { get; set; }
    public string? IpAddress { get; set; }
}
