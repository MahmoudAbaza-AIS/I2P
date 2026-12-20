using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Application.Ports;

public interface IDestinationPolicy
{
    /// <summary>
    /// Validates the instance destination (and token endpoint when OAuth2) before any outbound call.
    /// Throws <see cref="InvalidOperationException"/> when the destination is not permitted.
    /// </summary>
    Task EnsureOutboundAllowedAsync(
        HttpApiConnectorInstance instance,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Resolves the effective request URI for the API call (may rewrite via provisioned route).
    /// </summary>
    Task<Uri> ResolveRequestUriAsync(
        HttpApiConnectorInstance instance,
        CancellationToken cancellationToken = default);
}

public interface IProvisionedRouteResolver
{
    /// <summary>
    /// Resolves a provisioned customer route id to an egress base or full URI rewrite.
    /// Returns null when the route is unknown — callers must fail closed.
    /// </summary>
    Task<ProvisionedRouteResolution?> ResolveAsync(
        string provisionedRouteId,
        Uri destinationUrl,
        CancellationToken cancellationToken = default);
}

public sealed record ProvisionedRouteResolution(Uri EffectiveRequestUri);
