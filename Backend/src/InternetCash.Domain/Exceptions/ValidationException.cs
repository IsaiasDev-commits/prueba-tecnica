namespace InternetCash.Domain.Exceptions;

/// <summary>Errores de validación por campo (HTTP 400).</summary>
public class ValidationException : AppException
{
    public IReadOnlyDictionary<string, string[]> Errors { get; }

    public ValidationException(IDictionary<string, List<string>> errors)
        : base("Existen errores de validación.")
    {
        Errors = errors.ToDictionary(e => e.Key, e => e.Value.ToArray());
    }

    public ValidationException(string field, string message)
        : this(new Dictionary<string, List<string>> { [field] = new() { message } }) { }
}
