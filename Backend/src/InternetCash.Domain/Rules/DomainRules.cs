using System.Text.RegularExpressions;

namespace InternetCash.Domain.Rules;

/// <summary>Acumula errores de validación por campo.</summary>
public sealed class RuleErrors
{
    private readonly Dictionary<string, List<string>> _errors = new();

    public bool HasErrors => _errors.Count > 0;
    public IDictionary<string, List<string>> Errors => _errors;

    public void Add(string field, string message)
    {
        if (!_errors.TryGetValue(field, out var list))
            _errors[field] = list = new List<string>();
        list.Add(message);
    }

    public void AddIf(string field, string? message)
    {
        if (message is not null) Add(field, message);
    }

    public void ThrowIfAny()
    {
        if (HasErrors) throw new Exceptions.ValidationException(_errors);
    }
}

public static partial class UserRules
{
    [GeneratedRegex("^(?=.*[A-Za-z])(?=.*\\d)[A-Za-z\\d]{8,20}$")]
    private static partial Regex UsernameRegex();

    [GeneratedRegex("^(?=.*\\d)(?=.*[A-Z]).{8,30}$")]
    private static partial Regex PasswordRegex();

    public static string? ValidateUsername(string? username)
    {
        if (string.IsNullOrWhiteSpace(username)) return "El nombre de usuario es obligatorio.";
        if (username.Length < 8 || username.Length > 20) return "El nombre de usuario debe tener entre 8 y 20 caracteres.";
        if (!UsernameRegex().IsMatch(username))
            return "El nombre de usuario debe contener letras y al menos un número, sin caracteres especiales.";
        return null;
    }

    public static string? ValidatePassword(string? password)
    {
        if (string.IsNullOrEmpty(password)) return "La contraseña es obligatoria.";
        if (password.Length < 8 || password.Length > 30) return "La contraseña debe tener entre 8 y 30 caracteres.";
        if (!PasswordRegex().IsMatch(password))
            return "La contraseña debe contener al menos un número y una letra mayúscula.";
        return null;
    }

    public static string? ValidateFullName(string? fullName)
    {
        if (string.IsNullOrWhiteSpace(fullName)) return "El nombre completo es obligatorio.";
        if (fullName.Trim().Length > 100) return "El nombre completo no puede superar 100 caracteres.";
        return null;
    }
}

public static partial class CommonRules
{
    [GeneratedRegex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")]
    private static partial Regex EmailRegex();

    public static string? ValidateEmail(string? email, int maxLength = 120)
    {
        if (string.IsNullOrWhiteSpace(email)) return "El correo es obligatorio.";
        if (email.Length > maxLength) return $"El correo no puede superar {maxLength} caracteres.";
        if (!EmailRegex().IsMatch(email)) return "El correo no tiene un formato válido.";
        return null;
    }

    public static string? ValidateRequired(string? value, string label, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value)) return $"{label} es obligatorio.";
        if (value.Trim().Length > maxLength) return $"{label} no puede superar {maxLength} caracteres.";
        return null;
    }
}

public static partial class ClientRules
{
    [GeneratedRegex("^\\d{10,13}$")]
    private static partial Regex IdentificationRegex();

    [GeneratedRegex("^09\\d{8,11}$")]
    private static partial Regex PhoneRegex();

    public static string? ValidateIdentification(string? identification)
    {
        if (string.IsNullOrWhiteSpace(identification)) return "La identificación es obligatoria.";
        if (!IdentificationRegex().IsMatch(identification))
            return "La identificación debe contener solo números, entre 10 y 13 dígitos.";
        return null;
    }

    public static string? ValidatePhone(string? phone)
    {
        if (string.IsNullOrWhiteSpace(phone)) return "El teléfono es obligatorio.";
        if (!PhoneRegex().IsMatch(phone))
            return "El teléfono debe contener solo números, iniciar con 09 y tener entre 10 y 13 dígitos.";
        return null;
    }

    public static string? ValidateAddress(string? address, string label)
    {
        if (string.IsNullOrWhiteSpace(address)) return $"{label} es obligatoria.";
        var length = address.Trim().Length;
        if (length < 20 || length > 100) return $"{label} debe tener entre 20 y 100 caracteres.";
        return null;
    }
}

public static partial class TurnRules
{
    [GeneratedRegex("^[A-Z]{2}\\d{4}$")]
    private static partial Regex DescriptionRegex();

    [GeneratedRegex("^[A-Z]{2}$")]
    private static partial Regex PrefixRegex();

    public const int MaxSequence = 9999;

    public static bool IsValidDescription(string? description) =>
        description is not null && DescriptionRegex().IsMatch(description);

    public static bool IsValidPrefix(string? prefix) => prefix is not null && PrefixRegex().IsMatch(prefix);

    public static string BuildDescription(string prefix, int sequence)
    {
        if (!IsValidPrefix(prefix)) throw new ArgumentException("El prefijo debe ser de 2 letras mayúsculas.", nameof(prefix));
        if (sequence < 1 || sequence > MaxSequence) throw new ArgumentOutOfRangeException(nameof(sequence));
        return $"{prefix}{sequence:D4}";
    }
}
