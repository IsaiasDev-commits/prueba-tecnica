namespace InternetCash.Infrastructure.Services.Email;

/// <summary>Correo enmascarado para los logs: <c>a***@dominio.com</c>.</summary>
public static class EmailAddressMasking
{
    public static string Mask(string email)
    {
        var at = email.IndexOf('@');
        return at <= 0 ? "***" : $"{email[0]}***{email[at..]}";
    }
}
