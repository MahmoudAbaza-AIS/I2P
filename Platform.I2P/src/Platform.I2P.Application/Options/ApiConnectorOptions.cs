namespace Platform.I2P.Application.Options;

/// <summary>Configuration for API connector import limits and MongoDB catalog storage.</summary>
public sealed class ApiConnectorOptions
{
    public const string SectionName = "ApiConnectors";

    /// <summary>Default upload limit: 1 MiB.</summary>
    public int MaxUploadBytes { get; set; } = 1_048_576;

    /// <summary>Maximum derived operations retained from one definition.</summary>
    public int MaxOperations { get; set; } = 5_000;

    /// <summary>Bound parser recursion / document nesting depth.</summary>
    public int MaxParserDepth { get; set; } = 64;

    public MongoApiConnectorOptions Mongo { get; set; } = new();
}

public sealed class MongoApiConnectorOptions
{
    /// <summary>
    /// MongoDB connection string. Prefer injecting via ConnectionStrings:MongoDb /
    /// env secrets — do not commit credentials.
    /// </summary>
    public string ConnectionString { get; set; } = string.Empty;

    public string DatabaseName { get; set; } = "platform_i2p";

    public string CollectionName { get; set; } = "api_connectors";

    /// <summary>Secret reference resolved via ISecretsProvider (e.g. mongodb:username).</summary>
    public string UsernameSecretReference { get; set; } = "mongodb:username";

    /// <summary>Secret reference resolved via ISecretsProvider (e.g. mongodb:password).</summary>
    public string PasswordSecretReference { get; set; } = "mongodb:password";

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(ConnectionString);
}
