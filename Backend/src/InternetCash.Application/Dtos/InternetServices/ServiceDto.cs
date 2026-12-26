namespace InternetCash.Application.Dtos.InternetServices;

public record ServiceDto(
    int ServiceId, string ServiceName, string ServiceDescription, int SpeedMbps, decimal Price,
    bool Active, IReadOnlyList<DeviceDto> Devices);
