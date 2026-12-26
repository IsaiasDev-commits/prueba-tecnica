namespace InternetCash.Domain.Rules;

/// <summary>Acumula errores de validación por campo.</summary>
public sealed class RuleErrors
{
    private readonly Dictionary<string, List<string>> _errors = new();

    public bool HasErrors => _errors.Count > 0;
    public IDictionary<string, List<string>> Errors => _errors;

    public void Add(string field, string message)
    {
        if (!_errors.TryGetValue(field, out var list))
            _errors[field] = list = new List<string>();
        list.Add(message);
    }

    public void AddIf(string field, string? message)
    {
        if (message is not null) Add(field, message);
    }

    public void ThrowIfAny()
    {
        if (HasErrors) throw new Exceptions.ValidationException(_errors);
    }
}
