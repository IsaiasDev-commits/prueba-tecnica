namespace InternetCash.Domain;

public static class ContractStatuses
{
    public const string Current = "VIG";
    public const string Renewal = "REN";
    public const string Replaced = "SUS";
    public const string Cancelled = "CAN";

    public static readonly string[] ActiveStatuses = { Current, Renewal };
}
