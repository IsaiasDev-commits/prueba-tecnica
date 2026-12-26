namespace InternetCash.Domain;

/// <summary>Límites numéricos del negocio.</summary>
public static class BusinessLimits
{
    /// <summary>Columnas monetarias decimal(10,2).</summary>
    public const int MoneyPrecision = 10;
    public const int MoneyScale = 2;
    /// <summary>Mayor importe representable en decimal(10,2) sin redondeo hacia arriba.</summary>
    public const decimal MaxMoneyAmount = 99_999_999m;

    public const int DefaultContractTermMonths = 12;
    public const int MinContractTermMonths = 1;
    public const int MaxContractTermMonths = 60;

    public const int MinSpeedMbps = 1;
    public const int MaxSpeedMbps = 100_000;
}
