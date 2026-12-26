namespace InternetCash.Application.Imports;

/// <summary>Estado de un trabajo durante su ejecución.</summary>
public sealed class ImportState(int ownerId, int ownerRolId, DateTime now)
{
    public int OwnerId { get; } = ownerId;
    public int OwnerRolId { get; } = ownerRolId;
    public DateTime Now { get; set; } = now;
    /// <summary>Claves ya vistas en el archivo, por tipo (identificación, usuario, correo).</summary>
    private readonly Dictionary<string, HashSet<string>> _seen = new();

    public HashSet<string> Seen(string keyType)
    {
        if (!_seen.TryGetValue(keyType, out var set)) _seen[keyType] = set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        return set;
    }
}
