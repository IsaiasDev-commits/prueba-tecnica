namespace InternetCash.Application.Dtos.Reporting;

public record ActiveSessionDto(int UserId, string Username, string RolName, DateTime StartDate, DateTime LastActivity);
