namespace InternetCash.Domain;

/// <summary>Estados del turno / atención.</summary>
public static class TurnStatuses
{
    public const string Pending = "PEN";
    public const string InAttention = "EAT";
    public const string Attended = "ATE";
    public const string Cancelled = "ANU";
}
