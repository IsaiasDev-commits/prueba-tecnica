using InternetCash.Domain.Exceptions;
using InternetCash.Domain.ValueObjects;

namespace InternetCash.Domain.Entities;

/// <summary>
/// Sesión de uso exclusivo de una caja por un cajero. Al cerrarla el cajero hace el arqueo: declara el efectivo contado,
/// que se compara con el esperado (fondo inicial más los cobros en efectivo de la sesión).
/// </summary>
public class CashSession
{
    public int CashSessionId { get; set; }
    public int CashId { get; set; }
    public Cash? Cash { get; set; }
    public int UserId { get; set; }
    public User? User { get; set; }
    public DateTime StartDate { get; set; }
    public DateTime LastActivity { get; set; }
    public DateTime? EndDate { get; set; }

    /// <summary>Fondo de cambio con el que se abrió la caja.</summary>
    public decimal OpeningAmount { get; set; }
    /// <summary>Efectivo que debía haber al cerrar, calculado y congelado en el cierre. Null si se cerró sin arqueo.</summary>
    public decimal? ExpectedCash { get; set; }
    /// <summary>Efectivo contado por el cajero al cerrar. Null si la sesión se cerró sin arqueo (logout, inactividad).</summary>
    public decimal? DeclaredCash { get; set; }
    public string? CloseNote { get; set; }

    public bool IsOpen => EndDate is null;

    /// <summary>Sobrante (positivo) o faltante (negativo) del arqueo.</summary>
    public decimal? Difference => DeclaredCash - ExpectedCash;

    /// <summary>Valida el fondo inicial: no negativo y dentro de la precisión de la base de datos.</summary>
    public static decimal ValidateOpeningAmount(decimal? amount)
    {
        var value = Money.Normalize(amount ?? 0);
        if (value < 0 || value > BusinessLimits.MaxMoneyAmount)
            throw new ValidationException("openingAmount", "El fondo inicial debe ser 0 o mayor y menor a 100 000 000.");
        return value;
    }

    /// <summary>
    /// Cierre con arqueo. Cualquier diferencia entre lo declarado y lo esperado exige una observación: el supervisor
    /// necesita saber por qué falta o sobra dinero.
    /// </summary>
    public void CloseWithCount(decimal expectedCash, decimal? declaredCash, string? note, DateTime now)
    {
        if (!IsOpen) throw new ConflictException("La sesión de caja ya está cerrada.");
        if (declaredCash is null)
            throw new ValidationException("declaredCash", "Indique el efectivo contado en la caja.");
        var declared = Money.Normalize(declaredCash.Value);
        if (declared < 0 || declared > BusinessLimits.MaxMoneyAmount)
            throw new ValidationException("declaredCash", "El efectivo contado debe ser 0 o mayor y menor a 100 000 000.");
        var text = note?.Trim();
        if (text?.Length > FieldLengths.Cashes.CloseNote)
            throw new ValidationException("note", $"La observación no puede superar {FieldLengths.Cashes.CloseNote} caracteres.");
        if (declared != expectedCash && string.IsNullOrEmpty(text))
            throw new ValidationException("note", "Hay una diferencia con el efectivo esperado: explique el motivo en la observación.");

        ExpectedCash = expectedCash;
        DeclaredCash = declared;
        CloseNote = string.IsNullOrEmpty(text) ? null : text;
        EndDate = now;
    }

    /// <summary>Cierre sin arqueo: cierre de sesión del usuario, bloqueo por un administrador o caja abandonada.</summary>
    public void Release(DateTime now)
    {
        if (IsOpen) EndDate = now;
    }
}
