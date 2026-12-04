namespace InternetCash.Application.Dtos;

// ---------- Auth ----------
public record LoginRequest(string Username, string Password);
public record LoginResponse(string Token, DateTime ExpiresAt, UserDto User);
public record ForgotPasswordRequest(string Email);
public record ResetPasswordRequest(string Token, string NewPassword);
public record MessageResponse(string Message);

// ---------- Menu ----------
public record MenuItemDto(int MenuId, string Title, string Route, string Icon, int Order);

// ---------- Users ----------
public record UserDto(
    int UserId, string Username, string FullName, string Email,
    int RolId, string RolName, string StatusId, string StatusDescription,
    DateTime CreationDate, int? UserCreate, string? CreatedByUsername,
    int? UserApproval, DateTime? DateApproval, DateTime? LastLogin, int FailedAttempts);

public record CreateUserRequest(string Username, string FullName, string Email, string Password, int RolId);
public record UpdateUserRequest(string Username, string FullName, string Email, int RolId, string? Password);
public record ChangeUserStatusRequest(string StatusId);
public record UserFilter(int? RolId, string? StatusId, string? Search);

public record BulkRowError(int Row, string Message);
public record BulkResult(int TotalRows, int Created, IReadOnlyList<BulkRowError> Errors);

// ---------- Clients ----------
public record ClientDto(
    int ClientId, string Name, string LastName, string Identification, string Email,
    string PhoneNumber, string Address, string ReferenceAddress, bool Active, DateTime CreationDate);

public record ClientRequest(
    string Name, string LastName, string Identification, string Email,
    string PhoneNumber, string Address, string ReferenceAddress);

public record ChangeActiveRequest(bool Active);

// ---------- Cash ----------
public record CashRequest(string CashDescription, bool Active);
public record CashUserDto(int UserId, string Username, string FullName, DateTime AssignDate);
public record CashDto(
    int CashId, string CashDescription, bool Active,
    IReadOnlyList<CashUserDto> Users, int? SessionUserId, string? SessionUsername, DateTime? SessionStart);
public record AssignUserRequest(int UserId);
public record CashSessionDto(int CashSessionId, int CashId, string CashDescription, int UserId, DateTime StartDate);

// ---------- Turns ----------
public record CreateTurnRequest(int CashId, string AttentionTypeId);
public record UpdateTurnRequest(int CashId);
public record TurnFilter(int? CashId, DateOnly? Date, string? StatusId, bool OnlyMine);
public record TurnDto(
    int TurnId, string Description, DateTime Date, DateOnly TurnDate,
    int CashId, string CashDescription, int UserGestorId, string GestorUsername,
    string AttentionTypeId, string AttentionTypeDescription, string StatusId, string StatusDescription,
    int? UserCashierId, string? CashierUsername, DateTime? CalledAt, DateTime? AttendedAt);

// ---------- Attentions ----------
public record AttentionDto(
    int AttentionId, int TurnId, string TurnDescription, int ClientId, string ClientName,
    string AttentionTypeId, string AttentionTypeDescription, string AttentionStatusId,
    int UserCashierId, string CashierUsername, DateTime AttentionDate, string? Detail);
public record CreateAttentionRequest(int TurnId, int ClientId, string? Detail);

// ---------- Services ----------
public record DeviceDto(int DeviceId, string DeviceName);
public record ServiceDto(
    int ServiceId, string ServiceName, string ServiceDescription, int SpeedMbps, decimal Price,
    bool Active, IReadOnlyList<DeviceDto> Devices);
public record ServiceRequest(
    string ServiceName, string ServiceDescription, int SpeedMbps, decimal Price, bool Active,
    IReadOnlyList<string>? Devices);
public record DeviceRequest(string DeviceName);

// ---------- Catalogs ----------
public record CatalogItemDto(string Id, string Description);
public record MethodPaymentDto(int MethodPaymentId, string Description);
public record MethodPaymentRequest(string Description);
public record AttentionTypeRequest(string AttentionTypeId, string Description);
public record RolDto(int RolId, string RolName);

// ---------- Contracts ----------
public record ContractDto(
    int ContractId, DateTime StartDate, DateTime EndDate,
    int ServiceId, string ServiceName, int SpeedMbps, decimal Price,
    string StatusId, string StatusDescription,
    int ClientId, string ClientName, string ClientIdentification,
    int MethodPaymentId, string MethodPaymentDescription,
    int? PreviousContractId, DateTime CreationDate);

public record CreateContractRequest(int TurnId, int ClientId, int ServiceId, int MethodPaymentId, int? TermMonths);
public record ChangeServiceRequest(int TurnId, int NewServiceId);
public record ChangePaymentMethodRequest(int TurnId, int MethodPaymentId);
public record CancelContractRequest(int TurnId, string? Reason);

// ---------- Payments ----------
public record PaymentDto(
    int PaymentId, DateTime PaymentDate, int ClientId, string ClientName, int ContractId,
    decimal Amount, int MethodPaymentId, string MethodPaymentDescription, int UserCashierId, string? Reference);
public record CreatePaymentRequest(int TurnId, int ContractId, decimal? Amount, int? MethodPaymentId, string? Reference);

// ---------- Home / Dashboard ----------
public record HomeSummaryDto(
    UserDto User, int TurnsAttendedToday, string TurnsScope,
    IReadOnlyList<UserDto> PendingApprovals, IReadOnlyList<CashDto> AssignedCashes);

public record CountItem(string Key, string Label, int Count);

public record UserIndicatorsDto(
    int TotalUsers, int ActiveSessions, int WithoutSession,
    int Blocked, int Pending, int Inactive, int Active, int Deleted, int LoginsToday,
    IReadOnlyList<CountItem> ByStatus, IReadOnlyList<CountItem> ByRole,
    IReadOnlyList<ActiveSessionDto> Sessions);

public record ActiveSessionDto(int UserId, string Username, string RolName, DateTime StartDate, DateTime LastActivity);

public record CashIndicatorDto(
    int CashId, string CashDescription, bool Active, int AssignedUsers, string? CurrentOperator,
    int TurnsCreated, int TurnsAttended, int TurnsPending, int TurnsCancelled);

public record CashierIndicatorDto(
    int UserId, string Username, int TurnsAttended, int Attentions, int ContractsCreated,
    int Payments, decimal PaymentsAmount);

public record ManagerIndicatorDto(int UserId, string Username, int TurnsAssigned, int TurnsAttended, int UsersCreated);

public record OperationIndicatorsDto(
    DateOnly From, DateOnly To,
    IReadOnlyList<CashIndicatorDto> Cashes,
    IReadOnlyList<CashierIndicatorDto> Cashiers,
    IReadOnlyList<ManagerIndicatorDto> Managers,
    IReadOnlyList<CountItem> TurnsByType);
