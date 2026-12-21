using Microsoft.Extensions.Options;
using MongoDB.Driver;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Domain.Exceptions;
using Platform.I2P.Infrastructure.Connectors;

namespace Platform.I2P.Infrastructure.Mongo;

public sealed class MongoApiConnectorRepository : IApiConnectorRepository
{
    private readonly IMongoCollection<ApiConnectorDocument> _collection;
    private readonly SemaphoreSlim _insertLock = new(1, 1);

    public MongoApiConnectorRepository(IMongoClient client, IOptions<ApiConnectorOptions> options)
    {
        var mongo = options.Value.Mongo;
        var database = client.GetDatabase(mongo.DatabaseName);
        _collection = database.GetCollection<ApiConnectorDocument>(mongo.CollectionName);
    }

    public async Task InsertAsync(ApiConnector connector, CancellationToken cancellationToken = default)
    {
        var document = ApiConnectorDocument.FromDomain(connector);
        var fingerprint = ConnectorDefinitionFingerprint.Create(
            connector.Definition.Content,
            connector.Definition.Format);

        await _insertLock.WaitAsync(cancellationToken);
        try
        {
            var existing = await _collection
                .Find(Builders<ApiConnectorDocument>.Filter.Empty)
                .Project(x => new { x.Definition.Content, x.Definition.Format })
                .ToListAsync(cancellationToken);

            if (existing.Any(item =>
                    string.Equals(
                        ConnectorDefinitionFingerprint.Create(item.Content, item.Format),
                        fingerprint,
                        StringComparison.Ordinal)))
            {
                throw new DuplicateConnectorException(DuplicateConnectorException.ApiDefinitionMessage);
            }

            await _collection.InsertOneAsync(document, cancellationToken: cancellationToken);
        }
        finally
        {
            _insertLock.Release();
        }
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
