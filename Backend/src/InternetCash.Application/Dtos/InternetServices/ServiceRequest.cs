namespace InternetCash.Application.Dtos.InternetServices;

public record ServiceRequest(
    string ServiceName, string ServiceDescription, int SpeedMbps, decimal Price, bool Active,
    IReadOnlyList<string>? Devices);
