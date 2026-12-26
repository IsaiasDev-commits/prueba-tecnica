using InternetCash.Application.Abstractions;
using Microsoft.EntityFrameworkCore.Storage;

namespace InternetCash.Infrastructure.Persistence;

/// <summary>Adaptador de <see cref="IDbContextTransaction"/> al puerto <see cref="IAppTransaction"/>.</summary>
internal sealed class EfTransaction : IAppTransaction
{
    private readonly IDbContextTransaction _inner;

    public EfTransaction(IDbContextTransaction inner) => _inner = inner;

    public Task CommitAsync(CancellationToken ct = default) => _inner.CommitAsync(ct);

    public ValueTask DisposeAsync() => _inner.DisposeAsync();
}
