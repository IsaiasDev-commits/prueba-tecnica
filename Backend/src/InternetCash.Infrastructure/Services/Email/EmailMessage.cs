namespace InternetCash.Infrastructure.Services.Email;

public sealed record EmailMessage(string To, string Subject, string HtmlBody);
