namespace InternetCash.Domain.Entities;

public class MethodPayment : ISoftDelete
{
    public int MethodPaymentId { get; set; }
    public string Description { get; set; } = string.Empty;
    public bool IsDeleted { get; set; }
}
