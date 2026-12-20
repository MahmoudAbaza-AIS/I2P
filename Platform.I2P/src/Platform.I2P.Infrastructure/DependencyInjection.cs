using MassTransit;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using MongoDB.Driver;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Application.Commands.HttpApiConnectors;
using Platform.I2P.Infrastructure.HttpApi;
using Platform.I2P.Infrastructure.Messaging;
using Platform.I2P.Infrastructure.Mongo;
using Platform.I2P.Infrastructure.Observability;
using Platform.I2P.Infrastructure.OpenApi;
using Platform.I2P.Infrastructure.Persistence;
using Platform.I2P.Infrastructure.Persistence.Repositories;
using Platform.I2P.Infrastructure.Resilience;
using Platform.I2P.Infrastructure.Secrets;

namespace Platform.I2P.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddI2PInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration,
        IHostEnvironment environment)
    {
        services.AddOptions<ResilienceOptions>()
            .Bind(configuration.GetSection("Resilience"))
            .ValidateOnStart();
        services.AddSingleton<IValidateOptions<ResilienceOptions>, ResilienceOptionsValidator>();
        services.Configure<ClientCredentialsOptions>(configuration.GetSection("Auth:ClientCredentials"));

        services.AddOptions<MessagingOptions>()
            .Bind(configuration.GetSection(MessagingOptions.SectionName))
            .ValidateOnStart();
        services.AddSingleton<IValidateOptions<MessagingOptions>, MessagingOptionsValidator>();

        services.AddOptions<OutboxDeliveryOptions>()
            .Bind(configuration.GetSection(OutboxDeliveryOptions.SectionName))
            .ValidateOnStart();

        var connectionString = ResolveConnectionString(configuration, environment);

        services.AddDbContext<I2PDbContext>(options =>
            options.UseSqlServer(connectionString));

        services.AddScoped<IIntegrationEndpointRepository, IntegrationEndpointRepository>();
        services.AddScoped<IFieldMappingRepository, FieldMappingRepository>();
        services.AddScoped<IExchangeRecordRepository, ExchangeRecordRepository>();
        services.AddScoped<IHttpApiConnectorInstanceRepository, HttpApiConnectorInstanceRepository>();
        services.AddScoped<IAuditWriter, EfAuditWriter>();
        services.AddScoped<IUnitOfWork, EfUnitOfWork>();
        services.AddScoped<IEventPublisher, MassTransitEventPublisher>();
        services.AddScoped<IDeadLetterOutboxService, DeadLetterOutboxService>();
        services.AddSingleton<ISecretsProvider, VaultSecretsProvider>();
        services.AddHttpClient("i2p-oauth");
        services.AddSingleton<IAccessTokenProvider, CachedAccessTokenProvider>();
        services.AddSingleton<OutboxMetrics>();
        services.AddHostedService<OutboxMetricsCollector>();
        services.AddHostedService<OutboxDeadLetterSweeper>();
        services.AddSingleton<MessagingHealthCheck>();

        services.AddOptions<HttpApiConnectorOptions>()
            .Bind(configuration.GetSection(HttpApiConnectorOptions.SectionName));
        services.AddSingleton<IProvisionedRouteResolver, ConfigProvisionedRouteResolver>();
        services.AddSingleton<IDestinationPolicy, DestinationPolicy>();
        services.AddSingleton<HttpApiConnectorTestRateLimiter>();

        services.AddOptions<ApiConnectorOptions>()
            .Bind(configuration.GetSection(ApiConnectorOptions.SectionName))
            .PostConfigure(opts =>
            {
                // Prefer ConnectionStrings:MongoDb when ApiConnectors:Mongo:ConnectionString is empty.
                if (string.IsNullOrWhiteSpace(opts.Mongo.ConnectionString))
                {
                    opts.Mongo.ConnectionString = configuration.GetConnectionString("MongoDb") ?? string.Empty;
                }
            });
        services.AddSingleton<IOpenApiDefinitionParser, OpenApiDefinitionParser>();
        RegisterApiConnectorPersistence(services, configuration, environment);

        var messaging = configuration.GetSection(MessagingOptions.SectionName).Get<MessagingOptions>()
            ?? new MessagingOptions();

        services.AddMassTransit(x =>
        {
            x.AddEntityFrameworkOutbox<I2PDbContext>(o =>
            {
                o.QueryDelay = TimeSpan.FromSeconds(1);
                o.UseSqlServer();
                o.UseBusOutbox(busOutbox =>
                {
                    busOutbox.MessageDeliveryLimit = 50;
                    // Single-message delivery batches preserve publish order for a partition (NFR-REL-036).
                    busOutbox.MessageDeliveryTimeout = TimeSpan.FromSeconds(10);
                    if (!messaging.IsConfigured)
                    {
                        // Development without Rabbit: stage outbox rows but do not deliver (D-02).
                        busOutbox.DisableDeliveryService();
                    }
                });
            });

            x.AddConfigureEndpointsCallback((context, _, cfg) =>
            {
                cfg.UseEntityFrameworkOutbox<I2PDbContext>(context);
            });

            if (messaging.IsConfigured)
            {
                x.UsingRabbitMq((context, cfg) =>
                {
                    var secrets = context.GetRequiredService<ISecretsProvider>();
                    var opts = context.GetRequiredService<IOptions<MessagingOptions>>().Value;
                    var (username, password) = ResolveRabbitMqCredentials(secrets, opts, environment);

                    cfg.Host(opts.Host, h =>
                    {
                        h.Username(username);
                        h.Password(password);
                        h.PublisherConfirmation = true;
                    });
                    cfg.ConfigureEndpoints(context);
                });
            }
            else
            {
                x.UsingInMemory((context, cfg) =>
                {
                    cfg.ConfigureEndpoints(context);
                });
            }
        });

        ValidateConnectorAddresses(configuration, environment);

        return services;
    }

    /// <summary>
    /// Resolves RabbitMQ credentials through <see cref="ISecretsProvider"/> (FR-SEC-031/034).
    /// Development may fall back to bound Messaging:RabbitMq:Username/Password for local compose.
    /// </summary>
    private static (string Username, string Password) ResolveRabbitMqCredentials(
        ISecretsProvider secrets,
        MessagingOptions options,
        IHostEnvironment environment)
    {
        var username = secrets.GetSecretAsync(options.UsernameSecretReference).GetAwaiter().GetResult()
            ?? secrets.GetSecretAsync("rabbitmq:username").GetAwaiter().GetResult();
        var password = secrets.GetSecretAsync(options.PasswordSecretReference).GetAwaiter().GetResult();

        if (environment.IsDevelopment())
        {
            username ??= string.IsNullOrWhiteSpace(options.Username) ? null : options.Username;
            password ??= string.IsNullOrWhiteSpace(options.Password) ? null : options.Password;
        }
        else if (!string.IsNullOrWhiteSpace(options.Password))
        {
            throw new InvalidOperationException(
                "Messaging:RabbitMq:Password must not be loaded from configuration outside Development. " +
                "Provide the secret via ISecretsProvider (env RABBITMQ_PASSWORD / I2P_SECRET_RABBITMQ_PASSWORD).");
        }

        if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(password))
        {
            throw new InvalidOperationException(
                "RabbitMQ credentials could not be resolved via ISecretsProvider " +
                $"('{options.UsernameSecretReference}' / '{options.PasswordSecretReference}').");
        }

        return (username, password);
    }

    private static string ResolveConnectionString(IConfiguration configuration, IHostEnvironment environment)
    {
        var fromEnv = Environment.GetEnvironmentVariable("ConnectionStrings__I2P")
            ?? Environment.GetEnvironmentVariable("I2P_CONNECTION_STRING");
        if (!string.IsNullOrWhiteSpace(fromEnv))
        {
            return fromEnv;
        }

        var configured = configuration.GetConnectionString("I2P");
        if (string.IsNullOrWhiteSpace(configured))
        {
            throw new InvalidOperationException(
                "Connection string 'I2P' is required via ConnectionStrings__I2P / I2P_CONNECTION_STRING / user-secrets.");
        }

        if (!environment.IsDevelopment() &&
            configured.Contains("Password=", StringComparison.OrdinalIgnoreCase) &&
            !configured.Contains("Trusted_Connection=True", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException(
                "Password-based SQL connection strings must not be loaded from appsettings outside Development. Use environment secrets.");
        }

        return configured;
    }

    private static void RegisterApiConnectorPersistence(
        IServiceCollection services,
        IConfiguration configuration,
        IHostEnvironment environment)
    {
        var options = configuration.GetSection(ApiConnectorOptions.SectionName).Get<ApiConnectorOptions>()
            ?? new ApiConnectorOptions();
        if (string.IsNullOrWhiteSpace(options.Mongo.ConnectionString))
        {
            options.Mongo.ConnectionString = configuration.GetConnectionString("MongoDb") ?? string.Empty;
        }

        if (!options.Mongo.IsConfigured)
        {
            if (!environment.IsDevelopment() &&
                !string.Equals(environment.EnvironmentName, "Test", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException(
                    "ApiConnectors MongoDB connection string is required outside Development/Test. " +
                    "Set ConnectionStrings:MongoDb or ApiConnectors:Mongo:ConnectionString.");
            }

            services.AddSingleton<InMemoryApiConnectorRepository>();
            services.AddSingleton<IApiConnectorRepository>(sp =>
                sp.GetRequiredService<InMemoryApiConnectorRepository>());
            services.AddSingleton<IConfiguredConnectorRepository, InMemoryConfiguredConnectorRepository>();
            services.AddSingleton<IApiConnectorLifecycleRepository, InMemoryApiConnectorLifecycleRepository>();
            services.AddSingleton<MongoDbHealthCheck>();
            return;
        }

        services.AddSingleton<IMongoClient>(_ => new MongoClient(options.Mongo.ConnectionString));
        services.AddSingleton<IApiConnectorRepository, MongoApiConnectorRepository>();
        services.AddSingleton<IConfiguredConnectorRepository, MongoConfiguredConnectorRepository>();
        services.AddSingleton<IApiConnectorLifecycleRepository, MongoApiConnectorLifecycleRepository>();
        services.AddSingleton<MongoDbHealthCheck>();
    }

    private static void ValidateConnectorAddresses(IConfiguration configuration, IHostEnvironment environment)
    {
        if (environment.IsDevelopment())
        {
            return;
        }

        foreach (var key in new[] { "Sap", "Mes", "Cmms", "Gis", "Lims" })
        {
            var baseAddress = configuration[$"Connectors:{key}:BaseAddress"];
            if (string.IsNullOrWhiteSpace(baseAddress))
            {
                continue;
            }

            if (!Uri.TryCreate(baseAddress, UriKind.Absolute, out var uri) ||
                !string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException(
                    $"Connectors:{key}:BaseAddress must use HTTPS outside Development (FR-SEC-011/012).");
            }
        }
    }
}
