namespace InternetCash.Application.Dtos.Reporting;

public record UserIndicatorsDto(
    int TotalUsers, int ActiveSessions, int WithoutSession,
    int Blocked, int Pending, int Inactive, int Active, int Deleted, int LoginsToday,
    IReadOnlyList<CountItem> ByStatus, IReadOnlyList<CountItem> ByRole,
    IReadOnlyList<ActiveSessionDto> Sessions);
