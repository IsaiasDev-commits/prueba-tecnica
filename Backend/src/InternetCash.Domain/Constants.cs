namespace InternetCash.Domain;

public static class Roles
{
    public const int AdminId = 1;
    public const int ManagerId = 2;
    public const int CashierId = 3;

    public const string Admin = "ADMINISTRADOR";
    public const string Manager = "GESTOR";
    public const string Cashier = "CAJERO";

    public const string AdminOrManager = Admin + "," + Manager;
}

public static class UserStatuses
{
    public const string Active = "ACT";
    public const string Inactive = "INA";
    public const string Blocked = "BLO";
    public const string Pending = "PEN";
}

/// <summary>Estados del turno / atención.</summary>
public static class TurnStatuses
{
    public const string Pending = "PEN";
    public const string InAttention = "EAT";
    public const string Attended = "ATE";
    public const string Cancelled = "ANU";
}

public static class ContractStatuses
{
    public const string Current = "VIG";
    public const string Renewal = "REN";
    public const string Replaced = "SUS";
    public const string Cancelled = "CAN";

    public static readonly string[] ActiveStatuses = { Current, Renewal };
}

public static class AttentionTypes
{
    public const string CustomerService = "AC";
    public const string Hiring = "CS";
    public const string ServiceChange = "CC";
    public const string PaymentMethodChange = "CF";
    public const string Cancellation = "CA";
    public const string Payment = "PS";
}

public static class SecurityPolicy
{
    public const int MaxFailedAttempts = 3;
    public const int MaxUsersPerCash = 2;
    /// <summary>Minutos sin actividad tras los cuales una sesión de caja se considera abandonada.</summary>
    public const int CashSessionStaleMinutes = 30;
}
