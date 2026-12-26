using InternetCash.Domain.ValueObjects;

namespace InternetCash.Domain.Rules;

public static partial class CommonRules
{
    public static string? ValidateEmail(string? email, int maxLength = FieldLengths.Clients.Email) =>
        EmailAddress.Validate(email, maxLength);

    public static string? ValidateRequired(string? value, string label, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value)) return $"{label} es obligatorio.";
        if (value.Trim().Length > maxLength) return $"{label} no puede superar {maxLength} caracteres.";
        return null;
    }
}
