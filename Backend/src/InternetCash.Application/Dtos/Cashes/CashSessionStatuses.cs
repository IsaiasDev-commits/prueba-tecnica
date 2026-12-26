namespace InternetCash.Application.Dtos.Cashes;

/// <summary>Situación de una sesión de caja respecto al arqueo.</summary>
public static class CashSessionStatuses
{
    public const string Open = "open";
    /// <summary>Cerrada con arqueo y sin diferencia.</summary>
    public const string Balanced = "balanced";
    /// <summary>Cerrada con arqueo y con sobrante o faltante.</summary>
    public const string Difference = "difference";
    /// <summary>Cerrada sin arqueo: cierre de sesión del usuario, bloqueo o caja abandonada.</summary>
    public const string Uncounted = "uncounted";

    public static readonly IReadOnlyList<string> All = [Open, Balanced, Difference, Uncounted];
}
