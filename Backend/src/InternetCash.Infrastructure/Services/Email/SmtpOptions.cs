namespace InternetCash.Infrastructure.Services.Email;

public class SmtpOptions
{
    public const string Section = "Smtp";
    public string Host { get; set; } = "localhost";
    public int Port { get; set; } = 1025;
    public bool EnableSsl { get; set; }
    public string? User { get; set; }
    public string? Password { get; set; }
    public string From { get; set; } = "no-reply@internetcash.local";
    public string FromName { get; set; } = "InternetCash";
}
