namespace Platform.I2P.Application.Ports;

public sealed record ConnectionTestOutcome(bool Succeeded, string Message, int? StatusCode = null);

/// <summary>
/// Server-side connection check for a configured REST or SOAP endpoint.
/// Applies the outbound destination policy before sending a request.
/// </summary>
public interface IConfiguredConnectorConnectionTester
{
    Task<ConnectionTestOutcome> TestAsync(Uri target, CancellationToken cancellationToken = default);
}

/// <summary>
/// Lifecycle state for imported OpenAPI catalog definitions.
/// Catalog definitions stay passive: lifecycle changes never trigger outbound calls.
/// </summary>
public interface IApiConnectorLifecycleRepository
{
    Task<string?> GetStateAsync(Guid id, CancellationToken cancellationToken = default);

    Task<IReadOnlyDictionary<Guid, string>> GetStatesAsync(
        IReadOnlyCollection<Guid> ids,
        CancellationToken cancellationToken = default);

    Task SetStateAsync(Guid id, string state, CancellationToken cancellationToken = default);
}
