namespace InternetCash.Application.Abstractions;

public class AppOptions
{
    public const string Section = "App";
    public string FrontendUrl { get; set; } = "http://localhost:4200";
    public string TimeZone { get; set; } = "America/Guayaquil";
    /// <summary>Razón social impresa en los comprobantes de pago.</summary>
    public string CompanyName { get; set; } = "InternetCash";
    public int PasswordResetMinutes { get; set; } = 30;
}
