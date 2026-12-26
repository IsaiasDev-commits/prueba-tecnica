using System.Text.Json;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;

namespace InternetCash.Infrastructure.Persistence;

/// <summary>
/// Convierte los cambios del ChangeTracker en registros de auditoría. Solo audita entidades administrativas y
/// financieras; nunca copia contraseñas ni tokens (se sustituyen por "***").
/// </summary>
internal static class ChangeAudit
{
    private static readonly HashSet<Type> Audited =
    [
        typeof(User), typeof(UserCash), typeof(Cash), typeof(CashSession), typeof(Service), typeof(Device),
        typeof(MethodPayment), typeof(AttentionType), typeof(Contract), typeof(Payment), typeof(Client), typeof(Turn),
    ];

    /// <summary>Valores que jamás se copian (se registra solo que cambiaron).</summary>
    private static readonly HashSet<string> Masked = new(StringComparer.Ordinal) { nameof(User.Password), "TokenHash" };
    private static readonly HashSet<string> Ignored = new(StringComparer.Ordinal) { "RowVersion" };

    /// <summary>Contabilidad de inicio de sesión: ya tiene sus propios eventos (auth.*), no es un cambio administrativo.</summary>
    private static readonly HashSet<string> LoginBookkeeping =
        new(StringComparer.Ordinal) { nameof(User.FailedAttempts), nameof(User.LastLogin) };

    public const string MaskedValue = "***";

    internal sealed record Pending(EntityEntry Entry, string Action, string? Details, string? KeyBeforeSave);

    public static List<Pending> Capture(ChangeTracker tracker)
    {
        var result = new List<Pending>();
        foreach (var entry in tracker.Entries())
        {
            if (!Audited.Contains(entry.Metadata.ClrType)) continue;
            switch (entry.State)
            {
                case EntityState.Added:
                    result.Add(new Pending(entry, AuditActions.Create, Serialize(Snapshot(entry)), null));
                    break;
                case EntityState.Deleted:
                    result.Add(new Pending(entry, AuditActions.Delete, null, Key(entry)));
                    break;
                case EntityState.Modified:
                    var changes = Changes(entry);
                    if (changes.Count == 0) break;
                    if (entry.Entity is User && changes.Keys.All(LoginBookkeeping.Contains)) break;
                    var softDeleted = changes.TryGetValue(nameof(ISoftDelete.IsDeleted), out var d) && d is object?[] { Length: 2 } pair
                        && Equals(pair[0], false) && Equals(pair[1], true);
                    result.Add(new Pending(entry, softDeleted ? AuditActions.Delete : AuditActions.Update, Serialize(changes), Key(entry)));
                    break;
            }
        }
        return result;
    }

    /// <summary>Registro final; la clave se lee después de guardar para conocer los identificadores generados.</summary>
    public static AuditLog ToLog(Pending p) => new()
    {
        Action = p.Action,
        EntityType = p.Entry.Metadata.ClrType.Name,
        EntityId = p.KeyBeforeSave ?? Key(p.Entry),
        Details = p.Details,
    };

    public static string? Truncate(string? value, int max) =>
        value is null || value.Length <= max ? value : value[..(max - 1)] + "…";

    private static string? Key(EntityEntry entry)
    {
        var key = entry.Metadata.FindPrimaryKey();
        return key is null ? null : string.Join(",", key.Properties.Select(p => entry.Property(p.Name).CurrentValue));
    }

    private static Dictionary<string, object?> Snapshot(EntityEntry entry)
    {
        var values = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var prop in entry.Properties)
        {
            var name = prop.Metadata.Name;
            if (Ignored.Contains(name) || prop.Metadata.IsPrimaryKey()) continue;
            values[name] = Masked.Contains(name) ? MaskedValue : prop.CurrentValue;
        }
        return values;
    }

    private static Dictionary<string, object?> Changes(EntityEntry entry)
    {
        var values = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var prop in entry.Properties)
        {
            var name = prop.Metadata.Name;
            if (!prop.IsModified || Ignored.Contains(name) || Equals(prop.OriginalValue, prop.CurrentValue)) continue;
            values[name] = Masked.Contains(name) ? MaskedValue : new[] { prop.OriginalValue, prop.CurrentValue };
        }
        return values;
    }

    private static string Serialize(Dictionary<string, object?> values) =>
        Truncate(JsonSerializer.Serialize(values), FieldLengths.Audit.Details)!;
}
