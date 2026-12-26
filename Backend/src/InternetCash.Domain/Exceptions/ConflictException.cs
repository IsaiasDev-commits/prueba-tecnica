namespace InternetCash.Domain.Exceptions;

/// <summary>Conflicto de concurrencia o duplicidad (HTTP 409).</summary>
public class ConflictException : AppException
{
    public ConflictException(string message) : base(message) { }
}
