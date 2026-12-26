namespace InternetCash.Domain.Entities;

public class Device : ISoftDelete
{
    public int DeviceId { get; set; }
    public string DeviceName { get; set; } = string.Empty;
    public int ServiceId { get; set; }
    public Service? Service { get; set; }
    public bool IsDeleted { get; set; }
}
