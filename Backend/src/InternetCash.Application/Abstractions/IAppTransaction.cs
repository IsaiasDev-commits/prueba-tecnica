namespace InternetCash.Application.Abstractions;

/// <summary>
/// Transacción de base de datos abierta por <see cref="IAppDbContext.BeginTransactionAsync"/>.
/// Si se libera sin <see cref="CommitAsync"/>, se revierte.
/// </summary>
public interface IAppTransaction : IAsyncDisposable
{
    Task CommitAsync(CancellationToken ct = default);
}
