namespace InternetCash.Domain.Entities;

public class Cash : ISoftDelete
{
    public int CashId { get; set; }
    public string CashDescription { get; set; } = string.Empty;
    public bool Active { get; set; } = true;
    public bool IsDeleted { get; set; }
    public ICollection<UserCash> UserCashes { get; set; } = new List<UserCash>();
    public ICollection<Turn> Turns { get; set; } = new List<Turn>();
}
