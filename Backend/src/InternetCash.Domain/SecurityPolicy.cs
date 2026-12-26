namespace InternetCash.Domain;

public static class SecurityPolicy
{
    public const int MaxFailedAttempts = 3;
    public const int MaxUsersPerCash = 2;
    /// <summary>Minutos sin actividad tras los cuales una sesión de caja se considera abandonada.</summary>
    public const int CashSessionStaleMinutes = 30;
    /// <summary>Cada cuántos minutos, como máximo, se escribe la última actividad de la sesión de login.</summary>
    public const int SessionActivityWriteIntervalMinutes = 1;
    /// <summary>Duración máxima de una sesión de login (el refresco no la extiende).</summary>
    public const int SessionMaxHours = 8;
}
