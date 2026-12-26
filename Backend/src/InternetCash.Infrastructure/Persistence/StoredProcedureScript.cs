using System.Reflection;
using System.Text.RegularExpressions;

namespace InternetCash.Infrastructure.Persistence;

/// <summary>Lee el script embebido de stored procedures y lo separa en lotes (GO).</summary>
public static class StoredProcedureScript
{
    public static IReadOnlyList<string> Batches()
    {
        using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("InternetCash.StoredProcedures.sql")
                           ?? throw new InvalidOperationException("No se encontró el script de stored procedures embebido.");
        using var reader = new StreamReader(stream);
        var script = reader.ReadToEnd();
        return Regex.Split(script, @"^\s*GO\s*$", RegexOptions.Multiline | RegexOptions.IgnoreCase)
            .Select(b => b.Trim())
            .Where(b => b.Length > 0 && Regex.IsMatch(b, @"\bCREATE\b", RegexOptions.IgnoreCase))
            .ToList();
    }
}
