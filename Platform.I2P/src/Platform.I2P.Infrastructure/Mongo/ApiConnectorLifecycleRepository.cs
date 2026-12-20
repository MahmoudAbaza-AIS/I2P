using System.Collections.Concurrent;
using Microsoft.Extensions.Options;
using MongoDB.Bson.Serialization.Attributes;
using MongoDB.Driver;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;

namespace Platform.I2P.Infrastructure.Mongo;

internal sealed class ApiConnectorLifecycleDocument
{
    [BsonId]
    [BsonRepresentation(MongoDB.Bson.BsonType.String)]
    public Guid Id { get; set; }

    public string State { get; set; } = "Imported";
    public DateTime UpdatedAtUtc { get; set; }
}

public sealed class MongoApiConnectorLifecycleRepository : IApiConnectorLifecycleRepository
{
    private readonly IMongoCollection<ApiConnectorLifecycleDocument> _collection;

    public MongoApiConnectorLifecycleRepository(IMongoClient client, IOptions<ApiConnectorOptions> options)
    {
        var database = client.GetDatabase(options.Value.Mongo.DatabaseName);
        _collection = database.GetCollection<ApiConnectorLifecycleDocument>("api_connector_lifecycle");
    }

    public async Task<string?> GetStateAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var document = await _collection.Find(x => x.Id == id).FirstOrDefaultAsync(cancellationToken);
        return document?.State;
    }

    public async Task<IReadOnlyDictionary<Guid, string>> GetStatesAsync(
        IReadOnlyCollection<Guid> ids,
        CancellationToken cancellationToken = default)
    {
        if (ids.Count == 0)
        {
            return new Dictionary<Guid, string>();
        }

        var documents = await _collection.Find(x => ids.Contains(x.Id)).ToListAsync(cancellationToken);
        return documents.ToDictionary(x => x.Id, x => x.State);
    }

    public async Task SetStateAsync(Guid id, string state, CancellationToken cancellationToken = default)
    {
        var document = new ApiConnectorLifecycleDocument
        {
            Id = id,
            State = state,
            UpdatedAtUtc = DateTime.UtcNow
        };
        await _collection.ReplaceOneAsync(
            x => x.Id == id,
            document,
            new ReplaceOptions { IsUpsert = true },
            cancellationToken);
    }
}

public sealed class InMemoryApiConnectorLifecycleRepository : IApiConnectorLifecycleRepository
{
    private readonly ConcurrentDictionary<Guid, string> _states = new();

    public Task<string?> GetStateAsync(Guid id, CancellationToken cancellationToken = default) =>
        Task.FromResult(_states.TryGetValue(id, out var state) ? state : null);

    public Task<IReadOnlyDictionary<Guid, string>> GetStatesAsync(
        IReadOnlyCollection<Guid> ids,
        CancellationToken cancellationToken = default)
    {
        IReadOnlyDictionary<Guid, string> result = ids
            .Where(_states.ContainsKey)
            .Distinct()
            .ToDictionary(id => id, id => _states[id]);
        return Task.FromResult(result);
    }

    public Task SetStateAsync(Guid id, string state, CancellationToken cancellationToken = default)
    {
        _states[id] = state;
        return Task.CompletedTask;
    }
}
