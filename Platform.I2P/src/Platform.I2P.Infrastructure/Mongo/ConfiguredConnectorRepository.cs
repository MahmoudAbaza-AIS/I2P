using System.Collections.Concurrent;
using Microsoft.Extensions.Options;
using MongoDB.Bson;
using MongoDB.Bson.Serialization.Attributes;
using MongoDB.Driver;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Domain.Exceptions;
using Platform.I2P.Infrastructure.Connectors;

namespace Platform.I2P.Infrastructure.Mongo;

internal sealed class ConfiguredConnectorDocument
{
    [BsonId]
    [BsonRepresentation(BsonType.String)]
    public Guid Id { get; set; }

    public string TenantId { get; set; } = string.Empty;
    public string InstanceId { get; set; } = string.Empty;
    public string InstanceIdKey { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public string Type { get; set; } = string.Empty;
    public string Parameters { get; set; } = string.Empty;
    public string ParametersFormat { get; set; } = "json";
    public string State { get; set; } = "Configured";
    public DateTime CreatedAtUtc { get; set; }
    public string CreatedBy { get; set; } = string.Empty;
    public bool? LastTestSucceeded { get; set; }
    public DateTime? LastTestedAtUtc { get; set; }
    public string? LastTestMessage { get; set; }
    public DateTime? StateChangedAtUtc { get; set; }

    public static ConfiguredConnectorDocument FromDomain(ConfiguredConnectorInstance instance) => new()
    {
        Id = instance.Id,
        TenantId = instance.TenantId,
        InstanceId = instance.InstanceId,
        InstanceIdKey = instance.InstanceId.ToLowerInvariant(),
        Label = instance.Label,
        Type = instance.Type,
        Parameters = instance.Parameters,
        ParametersFormat = instance.ParametersFormat,
        State = instance.State,
        CreatedAtUtc = instance.CreatedAtUtc.UtcDateTime,
        CreatedBy = instance.CreatedBy,
        LastTestSucceeded = instance.LastTestSucceeded,
        LastTestedAtUtc = instance.LastTestedAtUtc?.UtcDateTime,
        LastTestMessage = instance.LastTestMessage,
        StateChangedAtUtc = instance.StateChangedAtUtc?.UtcDateTime
    };

    public ConfiguredConnectorInstance ToDomain()
    {
        var instance = ConfiguredConnectorInstance.Create(
            TenantId,
            InstanceId,
            Label,
            Type,
            Parameters,
            ParametersFormat,
            CreatedBy,
            Id,
            new DateTimeOffset(DateTime.SpecifyKind(CreatedAtUtc, DateTimeKind.Utc)));

        instance.RestoreLifecycle(
            State,
            LastTestSucceeded,
            ToOffset(LastTestedAtUtc),
            LastTestMessage,
            ToOffset(StateChangedAtUtc));
        return instance;
    }

    private static DateTimeOffset? ToOffset(DateTime? value) =>
        value is null ? null : new DateTimeOffset(DateTime.SpecifyKind(value.Value, DateTimeKind.Utc));
}

public sealed class MongoConfiguredConnectorRepository : IConfiguredConnectorRepository
{
    private readonly IMongoCollection<ConfiguredConnectorDocument> _collection;
    private readonly SemaphoreSlim _indexLock = new(1, 1);
    private readonly SemaphoreSlim _insertLock = new(1, 1);
    private bool _indexReady;

    public MongoConfiguredConnectorRepository(IMongoClient client, IOptions<ApiConnectorOptions> options)
    {
        var database = client.GetDatabase(options.Value.Mongo.DatabaseName);
        _collection = database.GetCollection<ConfiguredConnectorDocument>("configured_connectors");
    }

    public async Task InsertAsync(ConfiguredConnectorInstance instance, CancellationToken cancellationToken = default)
    {
        await EnsureIndexAsync(cancellationToken);
        var fingerprint = ConnectorDefinitionFingerprint.Create(instance.Parameters, instance.ParametersFormat);

        await _insertLock.WaitAsync(cancellationToken);
        try
        {
            var existing = await _collection
                .Find(x => x.TenantId == instance.TenantId && x.Type == instance.Type)
                .Project(x => new { x.Parameters, x.ParametersFormat })
                .ToListAsync(cancellationToken);

            if (existing.Any(item =>
                    string.Equals(
                        ConnectorDefinitionFingerprint.Create(item.Parameters, item.ParametersFormat),
                        fingerprint,
                        StringComparison.Ordinal)))
            {
                throw new DuplicateConnectorException(DuplicateConnectorException.ConnectorMessage);
            }

            try
            {
                await _collection.InsertOneAsync(
                    ConfiguredConnectorDocument.FromDomain(instance),
                    cancellationToken: cancellationToken);
            }
            catch (MongoWriteException ex) when (ex.WriteError?.Category == ServerErrorCategory.DuplicateKey)
            {
                throw new InvalidOperationException(
                    $"Conflict: connector instance '{instance.InstanceId}' already exists.",
                    ex);
            }
        }
        finally
        {
            _insertLock.Release();
        }
    }

    public async Task<ConfiguredConnectorInstance?> GetByIdForTenantAsync(
        Guid id,
        string tenantId,
        CancellationToken cancellationToken = default)
    {
        var document = await _collection
            .Find(x => x.Id == id && x.TenantId == tenantId)
            .FirstOrDefaultAsync(cancellationToken);
        return document?.ToDomain();
    }

    public async Task UpdateAsync(ConfiguredConnectorInstance instance, CancellationToken cancellationToken = default)
    {
        await _collection.ReplaceOneAsync(
            x => x.Id == instance.Id && x.TenantId == instance.TenantId,
            ConfiguredConnectorDocument.FromDomain(instance),
            cancellationToken: cancellationToken);
    }

    public async Task<bool> InstanceIdExistsAsync(
        string tenantId,
        string instanceId,
        CancellationToken cancellationToken = default)
    {
        var key = instanceId.Trim().ToLowerInvariant();
        return await _collection
            .Find(x => x.TenantId == tenantId && x.InstanceIdKey == key)
            .AnyAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<ConfiguredConnectorInstance>> ListForTenantAsync(
        string tenantId,
        CancellationToken cancellationToken = default)
    {
        var documents = await _collection
            .Find(x => x.TenantId == tenantId)
            .SortByDescending(x => x.CreatedAtUtc)
            .Limit(500)
            .ToListAsync(cancellationToken);
        return documents.Select(d => d.ToDomain()).ToList();
    }

    private async Task EnsureIndexAsync(CancellationToken cancellationToken)
    {
        if (_indexReady)
        {
            return;
        }

        await _indexLock.WaitAsync(cancellationToken);
        try
        {
            if (_indexReady)
            {
                return;
            }

            var keys = Builders<ConfiguredConnectorDocument>.IndexKeys
                .Ascending(x => x.TenantId)
                .Ascending(x => x.InstanceIdKey);
            await _collection.Indexes.CreateOneAsync(
                new CreateIndexModel<ConfiguredConnectorDocument>(
                    keys,
                    new CreateIndexOptions { Unique = true, Name = "ux_tenant_instance" }),
                cancellationToken: cancellationToken);
            _indexReady = true;
        }
        finally
        {
            _indexLock.Release();
        }
    }
}

public sealed class InMemoryConfiguredConnectorRepository : IConfiguredConnectorRepository
{
    private readonly ConcurrentDictionary<Guid, ConfiguredConnectorInstance> _store = new();

    public Task InsertAsync(ConfiguredConnectorInstance instance, CancellationToken cancellationToken = default)
    {
        lock (_store)
        {
            if (_store.Values.Any(x =>
                    x.TenantId == instance.TenantId &&
                    string.Equals(x.InstanceId, instance.InstanceId, StringComparison.OrdinalIgnoreCase)))
            {
                throw new InvalidOperationException(
                    $"Conflict: connector instance '{instance.InstanceId}' already exists.");
            }

            var fingerprint = ConnectorDefinitionFingerprint.Create(instance.Parameters, instance.ParametersFormat);
            if (_store.Values.Any(x =>
                    x.TenantId == instance.TenantId &&
                    string.Equals(x.Type, instance.Type, StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(
                        ConnectorDefinitionFingerprint.Create(x.Parameters, x.ParametersFormat),
                        fingerprint,
                        StringComparison.Ordinal)))
            {
                throw new DuplicateConnectorException(DuplicateConnectorException.ConnectorMessage);
            }

            _store[instance.Id] = instance;
        }

        return Task.CompletedTask;
    }

    public Task<ConfiguredConnectorInstance?> GetByIdForTenantAsync(
        Guid id,
        string tenantId,
        CancellationToken cancellationToken = default)
    {
        _store.TryGetValue(id, out var instance);
        return Task.FromResult(instance is not null && instance.TenantId == tenantId ? instance : null);
    }

    public Task UpdateAsync(ConfiguredConnectorInstance instance, CancellationToken cancellationToken = default)
    {
        if (_store.TryGetValue(instance.Id, out var existing) && existing.TenantId == instance.TenantId)
        {
            _store[instance.Id] = instance;
        }

        return Task.CompletedTask;
    }

    public Task<bool> InstanceIdExistsAsync(
        string tenantId,
        string instanceId,
        CancellationToken cancellationToken = default)
    {
        var exists = _store.Values.Any(x =>
            x.TenantId == tenantId &&
            string.Equals(x.InstanceId, instanceId.Trim(), StringComparison.OrdinalIgnoreCase));
        return Task.FromResult(exists);
    }

    public Task<IReadOnlyList<ConfiguredConnectorInstance>> ListForTenantAsync(
        string tenantId,
        CancellationToken cancellationToken = default)
    {
        IReadOnlyList<ConfiguredConnectorInstance> items = _store.Values
            .Where(x => x.TenantId == tenantId)
            .OrderByDescending(x => x.CreatedAtUtc)
            .ToList();
        return Task.FromResult(items);
    }
}
