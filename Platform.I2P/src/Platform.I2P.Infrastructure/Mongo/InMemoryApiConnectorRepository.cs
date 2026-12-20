using System.Collections.Concurrent;
using Platform.I2P.Application.Ports;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Infrastructure.Mongo;

/// <summary>
/// Process-local catalog used when MongoDB is not configured (API unit tests / optional local).
/// </summary>
public sealed class InMemoryApiConnectorRepository : IApiConnectorRepository
{
    private readonly ConcurrentDictionary<Guid, ApiConnector> _store = new();

    public Task InsertAsync(ApiConnector connector, CancellationToken cancellationToken = default)
    {
        if (!_store.TryAdd(connector.Id, connector))
        {
            throw new InvalidOperationException($"API connector '{connector.Id}' already exists.");
        }

        return Task.CompletedTask;
    }

    public Task<ApiConnector?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        _store.TryGetValue(id, out var connector);
        return Task.FromResult(connector);
    }

    public Task<(IReadOnlyList<ApiConnector> Items, int TotalCount)> GetPagedAsync(
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        var ordered = _store.Values
            .OrderByDescending(x => x.CreatedAtUtc)
            .ToList();

        var items = ordered
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToList();

        return Task.FromResult(((IReadOnlyList<ApiConnector>)items, ordered.Count));
    }

    public void Clear() => _store.Clear();
}
