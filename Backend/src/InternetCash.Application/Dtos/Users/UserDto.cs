namespace InternetCash.Application.Dtos.Users;

public record UserDto(
    int UserId, string Username, string FullName, string Email,
    int RolId, string RolName, string StatusId, string StatusDescription,
    DateTime CreationDate, int? UserCreate, string? CreatedByUsername,
    int? UserApproval, DateTime? DateApproval, DateTime? LastLogin, int FailedAttempts);
