namespace InternetCash.Domain.Entities;

public class UserCash
{
    public int UserId { get; set; }
    public User? User { get; set; }
    public int CashId { get; set; }
    public Cash? Cash { get; set; }
    public DateTime AssignDate { get; set; }
    public int AssignedBy { get; set; }
}
