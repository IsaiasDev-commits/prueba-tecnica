namespace InternetCash.Domain;

/// <summary>Estados de un trabajo de importación.</summary>
public static class ImportJobStatuses
{
    public const string Queued = "Queued";
    public const string Running = "Running";
    public const string Completed = "Completed";
    public const string Failed = "Failed";
}
