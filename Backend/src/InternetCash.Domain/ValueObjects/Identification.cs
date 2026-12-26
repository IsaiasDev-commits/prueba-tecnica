using System.Text.RegularExpressions;

namespace InternetCash.Domain.ValueObjects;

/// <summary>Identificación de cliente (cédula o RUC): solo dígitos, entre 10 y 13.</summary>
public readonly partial record struct Identification
{
    [GeneratedRegex("^\\d{10,13}$")]
    private static partial Regex Format();

    public string Value { get; }

    private Identification(string value) => Value = value;

    public static string? Validate(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "La identificación es obligatoria.";
        if (!Format().IsMatch(raw)) return "La identificación debe contener solo números, entre 10 y 13 dígitos.";
        return null;
    }

    public static bool TryCreate(string? raw, out Identification identification, out string? error)
    {
        var normalized = raw?.Trim();
        error = Validate(normalized);
        identification = error is null ? new Identification(normalized!) : default;
        return error is null;
    }

    public override string ToString() => Value;
}
