namespace InternetCash.Domain.Entities;

/// <summary>Entidad con eliminación lógica.</summary>
public interface ISoftDelete
{
    bool IsDeleted { get; set; }
}

public class Rol
{
    public int RolId { get; set; }
    public string RolName { get; set; } = string.Empty;
    public ICollection<User> Users { get; set; } = new List<User>();
    public ICollection<RolMenu> RolMenus { get; set; } = new List<RolMenu>();
}

public class UserStatus
{
    public string StatusId { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
}

public class User : ISoftDelete
{
    public int UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    /// <summary>Hash BCrypt de la contraseña.</summary>
    public string Password { get; set; } = string.Empty;
    public int RolId { get; set; }
    public Rol? Rol { get; set; }
    public DateTime CreationDate { get; set; }
    public int? UserCreate { get; set; }
    public int? UserApproval { get; set; }
    public DateTime? DateApproval { get; set; }
    public string StatusId { get; set; } = string.Empty;
    public UserStatus? Status { get; set; }
    public int FailedAttempts { get; set; }
    public DateTime? LastLogin { get; set; }
    public bool IsDeleted { get; set; }
    public ICollection<UserCash> UserCashes { get; set; } = new List<UserCash>();
}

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

public class PasswordReset
{
    public int PasswordResetId { get; set; }
    public int UserId { get; set; }
    public User? User { get; set; }
    public string TokenHash { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? UsedAt { get; set; }
}

public class Menu
{
    public int MenuId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Route { get; set; } = string.Empty;
    public string Icon { get; set; } = string.Empty;
    public int MenuOrder { get; set; }
    public bool Active { get; set; } = true;
    public ICollection<RolMenu> RolMenus { get; set; } = new List<RolMenu>();
}

public class RolMenu
{
    public int RolId { get; set; }
    public Rol? Rol { get; set; }
    public int MenuId { get; set; }
    public Menu? Menu { get; set; }
}

public class Cash : ISoftDelete
{
    public int CashId { get; set; }
    public string CashDescription { get; set; } = string.Empty;
    public bool Active { get; set; } = true;
    public bool IsDeleted { get; set; }
    public ICollection<UserCash> UserCashes { get; set; } = new List<UserCash>();
    public ICollection<Turn> Turns { get; set; } = new List<Turn>();
}

public class UserCash
{
    public int UserId { get; set; }
    public User? User { get; set; }
    public int CashId { get; set; }
    public Cash? Cash { get; set; }
    public DateTime AssignDate { get; set; }
    public int AssignedBy { get; set; }
}

/// <summary>Sesión de uso exclusivo de una caja por un cajero.</summary>
public class CashSession
{
    public int CashSessionId { get; set; }
    public int CashId { get; set; }
    public Cash? Cash { get; set; }
    public int UserId { get; set; }
    public User? User { get; set; }
    public DateTime StartDate { get; set; }
    public DateTime LastActivity { get; set; }
    public DateTime? EndDate { get; set; }
}

public class AttentionType : ISoftDelete
{
    /// <summary>Prefijo de 2 letras mayúsculas usado en el código del turno.</summary>
    public string AttentionTypeId { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public bool IsDeleted { get; set; }
}

public class AttentionStatus
{
    public string StatusId { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
}

public class Turn : ISoftDelete
{
    public int TurnId { get; set; }
    public string Description { get; set; } = string.Empty;
    public DateTime Date { get; set; }
    public DateOnly TurnDate { get; set; }
    public int CashId { get; set; }
    public Cash? Cash { get; set; }
    public int UserGestorId { get; set; }
    public User? UserGestor { get; set; }
    public string AttentionTypeId { get; set; } = string.Empty;
    public AttentionType? AttentionType { get; set; }
    public string StatusId { get; set; } = string.Empty;
    public AttentionStatus? Status { get; set; }
    public int? UserCashierId { get; set; }
    public User? UserCashier { get; set; }
    public DateTime? CalledAt { get; set; }
    public DateTime? AttendedAt { get; set; }
    public bool IsDeleted { get; set; }
    public byte[] RowVersion { get; set; } = Array.Empty<byte>();
    public ICollection<Attention> Attentions { get; set; } = new List<Attention>();
}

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

public class Client : ISoftDelete
{
    public int ClientId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string Identification { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string Address { get; set; } = string.Empty;
    public string ReferenceAddress { get; set; } = string.Empty;
    public bool Active { get; set; } = true;
    public DateTime CreationDate { get; set; }
    public int? UserCreate { get; set; }
    public bool IsDeleted { get; set; }
    public ICollection<Contract> Contracts { get; set; } = new List<Contract>();
}

public class Service : ISoftDelete
{
    public int ServiceId { get; set; }
    public string ServiceName { get; set; } = string.Empty;
    public string ServiceDescription { get; set; } = string.Empty;
    public int SpeedMbps { get; set; }
    public decimal Price { get; set; }
    public bool Active { get; set; } = true;
    public bool IsDeleted { get; set; }
    public ICollection<Device> Devices { get; set; } = new List<Device>();
}

public class Device : ISoftDelete
{
    public int DeviceId { get; set; }
    public string DeviceName { get; set; } = string.Empty;
    public int ServiceId { get; set; }
    public Service? Service { get; set; }
    public bool IsDeleted { get; set; }
}

public class StatusContract
{
    public string StatusId { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
}

public class MethodPayment : ISoftDelete
{
    public int MethodPaymentId { get; set; }
    public string Description { get; set; } = string.Empty;
    public bool IsDeleted { get; set; }
}

public class Contract : ISoftDelete
{
    public int ContractId { get; set; }
    public DateTime StartDate { get; set; }
    public DateTime EndDate { get; set; }
    public int ServiceId { get; set; }
    public Service? Service { get; set; }
    public string StatusId { get; set; } = string.Empty;
    public StatusContract? Status { get; set; }
    public int ClientId { get; set; }
    public Client? Client { get; set; }
    public int MethodPaymentId { get; set; }
    public MethodPayment? MethodPayment { get; set; }
    public int? PreviousContractId { get; set; }
    public int UserCreate { get; set; }
    public DateTime CreationDate { get; set; }
    public bool IsDeleted { get; set; }
    public byte[] RowVersion { get; set; } = Array.Empty<byte>();
}

public class Payment : ISoftDelete
{
    public int PaymentId { get; set; }
    public DateTime PaymentDate { get; set; }
    public int ClientId { get; set; }
    public Client? Client { get; set; }
    public int ContractId { get; set; }
    public Contract? Contract { get; set; }
    public decimal Amount { get; set; }
    public int MethodPaymentId { get; set; }
    public MethodPayment? MethodPayment { get; set; }
    public int UserCashierId { get; set; }
    public string? Reference { get; set; }
    public bool IsDeleted { get; set; }
}
