namespace Platform.I2P.Application.Options;

public sealed class HttpApiConnectorOptions
{
    public const string SectionName = "HttpApiConnectors";

    public int TimeoutSeconds { get; set; } = 15;
    public int MaxResponseBytes { get; set; } = 1_048_576;
    public int MaxTestsPerTenantPerMinute { get; set; } = 30;
    public string[] DeniedHosts { get; set; } =
    [
        "169.254.169.254",
        "metadata.google.internal",
        "metadata",
        "localhost",
        "127.0.0.1",
        "::1"
    ];

    /// <summary>
    /// Optional map of provisionedRouteId → HTTPS gateway/base used to reach private customer APIs.
    /// Unresolved ids fail closed (no private-IP fallback).
    /// </summary>
    public Dictionary<string, string> ProvisionedRoutes { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}
