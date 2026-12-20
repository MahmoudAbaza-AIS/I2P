using Microsoft.Extensions.Options;
using MongoDB.Driver;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Infrastructure.Mongo;

public sealed class MongoApiConnectorRepository : IApiConnectorRepository
{
    private readonly IMongoCollection<ApiConnectorDocument> _collection;

    public MongoApiConnectorRepository(IMongoClient client, IOptions<ApiConnectorOptions> options)
    {
        var mongo = options.Value.Mongo;
        var database = client.GetDatabase(mongo.DatabaseName);
        _collection = database.GetCollection<ApiConnectorDocument>(mongo.CollectionName);
    }

    public async Task InsertAsync(ApiConnector connector, CancellationToken cancellationToken = default)
    {
        var document = ApiConnectorDocument.FromDomain(connector);
        await _collection.InsertOneAsync(document, cancellationToken: cancellationToken);
    }

    public async Task<ApiConnector?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var document = await _collection
            .Find(x => x.Id == id)
            .FirstOrDefaultAsync(cancellationToken);

        return document?.ToDomain();
    }

    public async Task<(IReadOnlyList<ApiConnector> Items, int TotalCount)> GetPagedAsync(
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        var filter = Builders<ApiConnectorDocument>.Filter.Empty;
        var total = (int)await _collection.CountDocumentsAsync(filter, cancellationToken: cancellationToken);

        var documents = await _collection
            .Find(filter)
            .SortByDescending(x => x.CreatedAtUtc)
            .Skip((page - 1) * pageSize)
            .Limit(pageSize)
            .ToListAsync(cancellationToken);

        return (documents.Select(d => d.ToDomain()).ToList(), total);
    }
}
