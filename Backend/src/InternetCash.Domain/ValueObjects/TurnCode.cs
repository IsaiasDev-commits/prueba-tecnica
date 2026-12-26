using System.Text.RegularExpressions;

namespace InternetCash.Domain.ValueObjects;

/// <summary>
/// Código de turno: prefijo del tipo de atención (2 letras mayúsculas) + secuencia diaria de 4 dígitos, p. ej. AC0001.
/// </summary>
public readonly partial record struct TurnCode
{
    [GeneratedRegex("^([A-Z]{2})(\\d{4})$")]
    private static partial Regex Format();

    [GeneratedRegex("^[A-Z]{2}$")]
    private static partial Regex PrefixFormat();

    public const int MaxSequence = 9999;

    public string Prefix { get; }
    public int Sequence { get; }

    private TurnCode(string prefix, int sequence)
    {
        Prefix = prefix;
        Sequence = sequence;
    }

    public static bool IsValidPrefix(string? prefix) => prefix is not null && PrefixFormat().IsMatch(prefix);

    public static TurnCode Create(string prefix, int sequence)
    {
        if (!IsValidPrefix(prefix)) throw new ArgumentException("El prefijo debe ser de 2 letras mayúsculas.", nameof(prefix));
        if (sequence is < 1 or > MaxSequence) throw new ArgumentOutOfRangeException(nameof(sequence));
        return new TurnCode(prefix, sequence);
    }

    public static bool TryParse(string? value, out TurnCode code)
    {
        var match = value is null ? null : Format().Match(value);
        var ok = match is { Success: true } && int.Parse(match.Groups[2].Value) >= 1;
        code = ok ? new TurnCode(match!.Groups[1].Value, int.Parse(match.Groups[2].Value)) : default;
        return ok;
    }

    public override string ToString() => $"{Prefix}{Sequence:D4}";
}
