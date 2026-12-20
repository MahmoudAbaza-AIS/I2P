using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Options;
using MongoDB.Bson;
using MongoDB.Driver;
using Platform.I2P.Application.Options;

namespace Platform.I2P.Infrastructure.Mongo;

/// <summary>
/// Readiness probe for the API connector catalog MongoDB. Not used for liveness.
/// </summary>
public sealed class MongoDbHealthCheck : IHealthCheck
{
    private readonly IServiceProvider _services;
    private readonly ApiConnectorOptions _options;

    public MongoDbHealthCheck(IServiceProvider services, IOptions<ApiConnectorOptions> options)
    {
        _services = services;
        _options = options.Value;
    }

    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        if (!_options.Mongo.IsConfigured)
        {
            return HealthCheckResult.Healthy(
                "MongoDB is not configured; API connector catalog uses in-memory storage.");
        }

        var client = _services.GetService<IMongoClient>();
        if (client is null)
        {
            return HealthCheckResult.Unhealthy("MongoDB is configured but the client is not registered.");
        }

        try
        {
            var database = client.GetDatabase(_options.Mongo.DatabaseName);
            await database.RunCommandAsync(
                (Command<BsonDocument>)"{ping:1}",
                cancellationToken: cancellationToken);
            return HealthCheckResult.Healthy("MongoDB ping succeeded.");
        }
        catch (Exception ex)
        {
            return HealthCheckResult.Unhealthy("MongoDB is unavailable.", ex);
        }
    }
}
