using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Mail;
using System.Security.Claims;
using System.Text;
using ClosedXML.Excel;
using InternetCash.Application.Abstractions;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace InternetCash.Infrastructure.Services;

public class JwtOptions
{
    public const string Section = "Jwt";
    public string Issuer { get; set; } = "InternetCash";
    public string Audience { get; set; } = "InternetCash";
    public string Key { get; set; } = string.Empty;
    public int ExpirationMinutes { get; set; } = 480;
}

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

public static class AppClaims
{
    public const string SessionId = "sid";
    public const string Role = "role";
    public const string UserId = JwtRegisteredClaimNames.Sub;
    public const string Username = JwtRegisteredClaimNames.UniqueName;
}

public class JwtTokenService : ITokenService
{
    private readonly JwtOptions _options;
    private readonly IClock _clock;

    public JwtTokenService(IOptions<JwtOptions> options, IClock clock)
    {
        _options = options.Value;
        _clock = clock;
    }

    public AccessToken CreateToken(User user, string roleName, Guid sessionId)
    {
        var expires = _clock.UtcNow.AddMinutes(_options.ExpirationMinutes);
        var claims = new[]
        {
            new Claim(JwtRegisteredClaimNames.Sub, user.UserId.ToString(CultureInfo.InvariantCulture)),
            new Claim(JwtRegisteredClaimNames.UniqueName, user.Username),
            new Claim(JwtRegisteredClaimNames.Email, user.Email),
            new Claim(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString()),
            new Claim(AppClaims.SessionId, sessionId.ToString()),
            new Claim(AppClaims.Role, roleName)
        };
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_options.Key));
        var token = new JwtSecurityToken(
            issuer: _options.Issuer,
            audience: _options.Audience,
            claims: claims,
            notBefore: _clock.UtcNow,
            expires: expires,
            signingCredentials: new SigningCredentials(key, SecurityAlgorithms.HmacSha256));
        return new AccessToken(new JwtSecurityTokenHandler().WriteToken(token), expires);
    }
}

public class BCryptPasswordHasher : IPasswordHasher
{
    public string Hash(string password) => BCrypt.Net.BCrypt.HashPassword(password, workFactor: 11);

    public bool Verify(string password, string hash)
    {
        try
        {
            return BCrypt.Net.BCrypt.Verify(password, hash);
        }
        catch (BCrypt.Net.SaltParseException)
        {
            return false;
        }
    }
}

public class SmtpEmailSender : IEmailSender
{
    private readonly SmtpOptions _options;
    private readonly ILogger<SmtpEmailSender> _logger;

    public SmtpEmailSender(IOptions<SmtpOptions> options, ILogger<SmtpEmailSender> logger)
    {
        _options = options.Value;
        _logger = logger;
    }

    public async Task SendAsync(string to, string subject, string htmlBody, CancellationToken ct = default)
    {
        using var message = new MailMessage
        {
            From = new MailAddress(_options.From, _options.FromName),
            Subject = subject,
            Body = htmlBody,
            IsBodyHtml = true,
            BodyEncoding = Encoding.UTF8,
            SubjectEncoding = Encoding.UTF8
        };
        message.To.Add(to);

        using var client = new SmtpClient(_options.Host, _options.Port) { EnableSsl = _options.EnableSsl };
        if (!string.IsNullOrEmpty(_options.User))
            client.Credentials = new NetworkCredential(_options.User, _options.Password);

        try
        {
            await client.SendMailAsync(message, ct);
            _logger.LogInformation("Correo '{Subject}' enviado a {To}", subject, to);
        }
        catch (SmtpException ex)
        {
            _logger.LogError(ex, "No se pudo enviar el correo a {To}", to);
            throw new BusinessRuleException("No se pudo enviar el correo de recuperación. Intente más tarde.");
        }
    }
}

/// <summary>Lector de .xlsx (ClosedXML) y .csv (separador coma o punto y coma).</summary>
public class SpreadsheetReader : ISpreadsheetReader
{
    private const int MaxRows = 5000;

    public IReadOnlyList<IReadOnlyDictionary<string, string>> Read(Stream content, string fileName)
    {
        var extension = Path.GetExtension(fileName).ToLowerInvariant();
        return extension switch
        {
            ".xlsx" => ReadXlsx(content),
            ".csv" => ReadCsv(content),
            _ => throw new BusinessRuleException("Formato no soportado. Use un archivo .xlsx o .csv.")
        };
    }

    private static List<IReadOnlyDictionary<string, string>> ReadXlsx(Stream content)
    {
        try
        {
            using var workbook = new XLWorkbook(content);
            var sheet = workbook.Worksheets.First();
            var range = sheet.RangeUsed();
            if (range is null) return new();
            var rows = range.RowsUsed().ToList();
            var headers = rows[0].Cells().Select(c => Normalize(c.GetString())).ToList();
            var result = new List<IReadOnlyDictionary<string, string>>();
            foreach (var row in rows.Skip(1).Take(MaxRows))
            {
                var dict = new Dictionary<string, string>();
                for (var i = 0; i < headers.Count; i++)
                    if (headers[i].Length > 0) dict[headers[i]] = row.Cell(i + 1).GetFormattedString().Trim();
                if (dict.Values.Any(v => v.Length > 0)) result.Add(dict);
            }
            return result;
        }
        catch (Exception ex) when (ex is not AppException)
        {
            throw new BusinessRuleException("No se pudo leer el archivo Excel. Verifique que sea un .xlsx válido.");
        }
    }

    private static List<IReadOnlyDictionary<string, string>> ReadCsv(Stream content)
    {
        using var reader = new StreamReader(content, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
        var lines = new List<string>();
        while (reader.ReadLine() is { } line)
            if (!string.IsNullOrWhiteSpace(line)) lines.Add(line);
        if (lines.Count == 0) return new();

        var separator = lines[0].Count(c => c == ';') > lines[0].Count(c => c == ',') ? ';' : ',';
        var headers = ParseLine(lines[0], separator).Select(Normalize).ToList();
        var result = new List<IReadOnlyDictionary<string, string>>();
        foreach (var line in lines.Skip(1).Take(MaxRows))
        {
            var values = ParseLine(line, separator);
            var dict = new Dictionary<string, string>();
            for (var i = 0; i < headers.Count; i++)
                if (headers[i].Length > 0) dict[headers[i]] = i < values.Count ? values[i].Trim() : string.Empty;
            result.Add(dict);
        }
        return result;
    }

    /// <summary>Parser CSV con soporte de comillas dobles.</summary>
    private static List<string> ParseLine(string line, char separator)
    {
        var values = new List<string>();
        var current = new StringBuilder();
        var quoted = false;
        for (var i = 0; i < line.Length; i++)
        {
            var c = line[i];
            if (quoted)
            {
                if (c == '"' && i + 1 < line.Length && line[i + 1] == '"') { current.Append('"'); i++; }
                else if (c == '"') quoted = false;
                else current.Append(c);
            }
            else if (c == '"') quoted = true;
            else if (c == separator) { values.Add(current.ToString()); current.Clear(); }
            else current.Append(c);
        }
        values.Add(current.ToString());
        return values;
    }

    private static string Normalize(string header)
    {
        var formD = header.Trim().ToLowerInvariant().Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder();
        foreach (var ch in formD)
            if (CharUnicodeInfo.GetUnicodeCategory(ch) != UnicodeCategory.NonSpacingMark && ch != ' ' && ch != '_')
                sb.Append(ch);
        return sb.ToString();
    }
}

public class BusinessClock : IClock
{
    private readonly TimeZoneInfo _zone;

    public BusinessClock(IOptions<AppOptions> options)
    {
        try
        {
            _zone = TimeZoneInfo.FindSystemTimeZoneById(options.Value.TimeZone);
        }
        catch (Exception)
        {
            _zone = TimeZoneInfo.CreateCustomTimeZone("UTC-5", TimeSpan.FromHours(-5), "UTC-5", "UTC-5");
        }
    }

    public DateTime UtcNow => DateTime.UtcNow;

    public DateOnly Today => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, _zone));

    public (DateTime From, DateTime To) DayRangeUtc(DateOnly day) => RangeUtc(day, day);

    public (DateTime From, DateTime To) RangeUtc(DateOnly from, DateOnly to)
    {
        var start = TimeZoneInfo.ConvertTimeToUtc(from.ToDateTime(TimeOnly.MinValue), _zone);
        var end = TimeZoneInfo.ConvertTimeToUtc(to.AddDays(1).ToDateTime(TimeOnly.MinValue), _zone);
        return (start, end);
    }
}
