namespace InternetCash.Application.Dtos.Cashes;

public record CashDto(
    int CashId, string CashDescription, bool Active,
    IReadOnlyList<CashUserDto> Users, int? SessionUserId, string? SessionUsername, DateTime? SessionStart);
