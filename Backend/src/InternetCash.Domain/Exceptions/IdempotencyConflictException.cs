namespace InternetCash.Domain.Exceptions;

/// <summary>La clave de idempotencia ya se usó con una solicitud distinta (HTTP 409, código propio).</summary>
public sealed class IdempotencyConflictException : ConflictException
{
    public IdempotencyConflictException()
        : base("La clave Idempotency-Key ya se usó con una solicitud distinta. Genere una clave nueva para otra operación.") { }
}
