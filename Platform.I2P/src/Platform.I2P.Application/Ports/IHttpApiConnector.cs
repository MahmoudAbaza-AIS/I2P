using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Application.Ports;

/// <summary>
/// Connector Framework port — the only component permitted to call customer HTTP destinations.
/// </summary>
public interface IHttpApiConnector
{
    Task<HttpApiConnectorExecutionResult> TestGetAsync(
        HttpApiConnectorInstance instance,
        CancellationToken cancellationToken = default);
}

public sealed record HttpApiConnectorExecutionResult(
    int StatusCode,
    string? ContentType,
    long ResponseBytes,
    string? MappingOutline,
    bool Succeeded,
    string? Message);
