namespace InternetCash.Domain.Exceptions;

public abstract class AppException : Exception
{
    protected AppException(string message) : base(message) { }
}

/// <summary>Regla de negocio incumplida (HTTP 400).</summary>
public class BusinessRuleException : AppException
{
    public BusinessRuleException(string message) : base(message) { }
}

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

public class NotFoundException : AppException
{
    public NotFoundException(string message) : base(message) { }
}

/// <summary>Conflicto de concurrencia o duplicidad (HTTP 409).</summary>
public class ConflictException : AppException
{
    public ConflictException(string message) : base(message) { }
}

public class ForbiddenException : AppException
{
    public ForbiddenException(string message) : base(message) { }
}

public class UnauthorizedException : AppException
{
    public UnauthorizedException(string message) : base(message) { }
}
