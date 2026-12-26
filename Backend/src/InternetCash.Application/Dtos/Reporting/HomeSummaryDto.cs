using InternetCash.Application.Dtos.Cashes;
using InternetCash.Application.Dtos.Users;

namespace InternetCash.Application.Dtos.Reporting;

public record HomeSummaryDto(
    UserDto User, int TurnsAttendedToday, string TurnsScope,
    IReadOnlyList<UserDto> PendingApprovals, IReadOnlyList<CashDto> AssignedCashes);
