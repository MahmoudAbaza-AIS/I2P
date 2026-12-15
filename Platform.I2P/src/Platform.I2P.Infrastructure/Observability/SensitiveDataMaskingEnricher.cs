using Serilog.Core;
using Serilog.Events;

namespace Platform.I2P.Infrastructure.Observability;

/// <summary>
/// Redacts log event properties whose names contain sensitive keywords (I2P-176).
/// Registered via <c>.Enrich.With&lt;SensitiveDataMaskingEnricher&gt;()</c> in Serilog config.
/// </summary>
public sealed class SensitiveDataMaskingEnricher : ILogEventEnricher
{
    private static readonly string[] SensitiveKeys =
    [
        "password",
        "token",
        "secret",
        "connectionstring",
        "authorization"
    ];

    private const string Redacted = "[REDACTED]";

    public void Enrich(LogEvent logEvent, ILogEventPropertyFactory propertyFactory)
    {
        var keysToRedact = new List<string>();

        foreach (var prop in logEvent.Properties)
        {
            foreach (var key in SensitiveKeys)
            {
                if (prop.Key.Contains(key, StringComparison.OrdinalIgnoreCase))
                {
                    keysToRedact.Add(prop.Key);
                    break;
                }
            }
        }

        foreach (var key in keysToRedact)
        {
            logEvent.AddOrUpdateProperty(propertyFactory.CreateProperty(key, Redacted));
        }
    }
}
