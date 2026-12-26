using System.Text.RegularExpressions;

namespace InternetCash.Domain.ValueObjects;

/// <summary>Correo electrónico normalizado (sin espacios alrededor) y con formato válido.</summary>
public readonly partial record struct EmailAddress
{
    [GeneratedRegex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")]
    private static partial Regex Format();

    public string Value { get; }

    private EmailAddress(string value) => Value = value;

    /// <summary>Devuelve el motivo por el que <paramref name="raw"/> no es válido, o null.</summary>
    public static string? Validate(string? raw, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "El correo es obligatorio.";
        if (raw.Length > maxLength) return $"El correo no puede superar {maxLength} caracteres.";
        if (!Format().IsMatch(raw)) return "El correo no tiene un formato válido.";
        return null;
    }

    public static bool TryCreate(string? raw, int maxLength, out EmailAddress email, out string? error)
    {
        var normalized = raw?.Trim();
        error = Validate(normalized, maxLength);
        email = error is null ? new EmailAddress(normalized!) : default;
        return error is null;
    }

    public override string ToString() => Value;
}
