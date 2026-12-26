namespace InternetCash.Domain.Entities;

public class Attention : ISoftDelete
{
    public int AttentionId { get; set; }
    public int TurnId { get; set; }
    public Turn? Turn { get; set; }
    public int ClientId { get; set; }
    public Client? Client { get; set; }
    public string AttentionTypeId { get; set; } = string.Empty;
    public AttentionType? AttentionType { get; set; }
    public string AttentionStatusId { get; set; } = string.Empty;
    public AttentionStatus? AttentionStatus { get; set; }
    public int UserCashierId { get; set; }
    public User? UserCashier { get; set; }
    public DateTime AttentionDate { get; set; }
    public string? Detail { get; set; }
    public bool IsDeleted { get; set; }
}
