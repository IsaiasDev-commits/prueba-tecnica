using InternetCash.Application.Abstractions;
using InternetCash.Domain.Entities;

namespace InternetCash.Application.Services;

/// <summary>
/// Operación de caja en curso: transacción que mantiene bloqueada la sesión de caja del cajero
/// hasta el commit. Mientras dure, un logout / cierre de caja / apertura concurrente espera.
/// </summary>
public sealed class CashOperation : IAsyncDisposable
{
    private readonly IAppTransaction _tx;

    internal CashOperation(IAppTransaction tx, int cashSessionId, Turn? turn)
    {
        _tx = tx;
        CashSessionId = cashSessionId;
        Turn = turn;
    }

    /// <summary>Sesión de caja bloqueada: los cobros de la operación se asocian a ella (arqueo).</summary>
    public int CashSessionId { get; }

    /// <summary>Turno bloqueado por la operación (null si la operación es solo sobre la caja).</summary>
    public Turn? Turn { get; }

    public Task CommitAsync(CancellationToken ct) => _tx.CommitAsync(ct);

    public ValueTask DisposeAsync() => _tx.DisposeAsync();
}
