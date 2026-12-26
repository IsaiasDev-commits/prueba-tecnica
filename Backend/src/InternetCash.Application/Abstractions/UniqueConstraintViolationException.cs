namespace InternetCash.Application.Abstractions;

/// <summary>
/// La base de datos rechazó una escritura por un índice o restricción única.
/// La lanza la capa de persistencia al guardar, a partir del código de error del proveedor (no del texto del mensaje),
/// para que Application no dependa del proveedor de base de datos.
/// </summary>
public sealed class UniqueConstraintViolationException : Exception
{
    public UniqueConstraintViolationException(Exception innerException)
        : base("La base de datos rechazó un valor duplicado.", innerException) { }
}
