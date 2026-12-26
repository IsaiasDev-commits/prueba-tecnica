namespace InternetCash.Domain.Exceptions;

/// <summary>Regla de negocio incumplida (HTTP 400).</summary>
public class BusinessRuleException : AppException
{
    public BusinessRuleException(string message) : base(message) { }
}
