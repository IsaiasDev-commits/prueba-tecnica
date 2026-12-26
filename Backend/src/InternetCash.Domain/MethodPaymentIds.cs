namespace InternetCash.Domain;

/// <summary>Formas de pago del catálogo inicial con significado para el negocio.</summary>
public static class MethodPaymentIds
{
    /// <summary>
    /// Efectivo: el único medio que entra físicamente en la caja y, por tanto, el que se cuenta en el arqueo. Los demás
    /// (tarjetas, transferencia) se concilian con el banco, no con el cajón.
    /// </summary>
    public const int Cash = 1;
}
