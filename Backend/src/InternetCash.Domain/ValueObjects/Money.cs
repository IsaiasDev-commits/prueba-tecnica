using System.Globalization;

namespace InternetCash.Domain.ValueObjects;

/// <summary>
/// Importe en dólares con la precisión de la base de datos (decimal(10,2)).
/// Se valida el valor <b>ya redondeado</b>, que es el que se almacena: 0.001 no puede registrarse como 0.00.
/// El redondeo es el de <see cref="decimal.Round(decimal, int)"/> (al par más cercano), el mismo que se usaba en v1.
/// </summary>
public readonly record struct Money
{
    public decimal Amount { get; }

    private Money(decimal amount) => Amount = amount;

    /// <summary>Crea un importe estrictamente positivo y no mayor que <see cref="BusinessLimits.MaxMoneyAmount"/>.</summary>
    public static bool TryCreatePositive(decimal value, out Money money)
    {
        var rounded = Normalize(value);
        money = new Money(rounded);
        return rounded > 0 && rounded <= BusinessLimits.MaxMoneyAmount;
    }

    /// <summary>Redondea a la escala almacenada (2 decimales).</summary>
    public static decimal Normalize(decimal value) => decimal.Round(value, BusinessLimits.MoneyScale);

    public override string ToString() => Amount.ToString("0.00", CultureInfo.InvariantCulture);
}
