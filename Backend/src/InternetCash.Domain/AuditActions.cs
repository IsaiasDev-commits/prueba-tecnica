namespace InternetCash.Domain;

/// <summary>Acciones registradas en la auditoría.</summary>
public static class AuditActions
{
    // Cambios de datos (detectados automáticamente al guardar)
    public const string Create = "create";
    public const string Update = "update";
    public const string Delete = "delete";

    // Operaciones realizadas por procedimientos almacenados
    public const string AssignCashier = "cash.assign_cashier";
    public const string OpenCash = "cash.open";
    public const string CloseCash = "cash.close";
    public const string CreateTurn = "turn.create";
    public const string ChangeContractService = "contract.change_service";

    // Documentos financieros
    public const string ReceiptIssued = "payment.receipt";
    public const string ReportExported = "report.export";

    // Cargas masivas
    public const string ImportQueued = "import.queued";
    public const string ImportCompleted = "import.completed";
    public const string ImportFailed = "import.failed";

    // Autenticación
    public const string LoginSucceeded = "auth.login";
    public const string LoginFailed = "auth.login_failed";
    public const string AccountBlocked = "auth.account_blocked";
    public const string Logout = "auth.logout";
    public const string RefreshTokenReused = "auth.refresh_token_reused";
    public const string PasswordReset = "auth.password_reset";

    /// <summary>Todas las acciones, en el orden en que se declaran (filtro de la pantalla de auditoría).</summary>
    public static readonly IReadOnlyList<string> All = typeof(AuditActions)
        .GetFields(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Static)
        .Where(f => f.IsLiteral && f.FieldType == typeof(string))
        .Select(f => (string)f.GetRawConstantValue()!)
        .ToArray();
}
