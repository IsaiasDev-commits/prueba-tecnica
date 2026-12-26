using InternetCash.Domain.Exceptions;

namespace InternetCash.Application.Imports;

internal static class ImportHeaders
{
    /// <summary>Cada grupo es una columna obligatoria con sus nombres alternativos.</summary>
    public static void Require(IReadOnlyCollection<string> headers, string[][] required)
    {
        var missing = required.Where(alternatives => !alternatives.Any(headers.Contains)).Select(a => a[^1]).ToList();
        if (missing.Count > 0)
            throw new BusinessRuleException($"Faltan columnas obligatorias: {string.Join(", ", missing)}.");
    }

    public static string Join(Domain.Rules.RuleErrors errors) => string.Join(" ", errors.Errors.SelectMany(e => e.Value));
}
