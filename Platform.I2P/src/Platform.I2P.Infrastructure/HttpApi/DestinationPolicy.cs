using System.Net;
using System.Net.Sockets;
using Microsoft.Extensions.Options;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Infrastructure.HttpApi;

public sealed class DestinationPolicy : IDestinationPolicy
{
    private readonly HttpApiConnectorOptions _options;
    private readonly IProvisionedRouteResolver _routes;

    public DestinationPolicy(
        IOptions<HttpApiConnectorOptions> options,
        IProvisionedRouteResolver routes)
    {
        _options = options.Value;
        _routes = routes;
    }

    public async Task EnsureOutboundAllowedAsync(
        HttpApiConnectorInstance instance,
        CancellationToken cancellationToken = default)
    {
        if (!instance.CanExecuteOutbound)
        {
            throw new InvalidOperationException(
                "Outbound calls require an Approved or Active instance with an intact approval fingerprint.");
        }

        var allowPrivateDestination = instance.NetworkPathKind == HttpApiNetworkPathKind.ProvisionedCustomerRoute;
        ValidateUri(new Uri(instance.DestinationUrl), "destination", blockPrivateAddresses: !allowPrivateDestination);
        if (!string.IsNullOrWhiteSpace(instance.TokenEndpointUrl))
        {
            // Token endpoint follows the same network-path rules as the API destination.
            ValidateUri(new Uri(instance.TokenEndpointUrl), "token endpoint", blockPrivateAddresses: !allowPrivateDestination);
        }

        _ = await ResolveRequestUriAsync(instance, cancellationToken);
    }

    public async Task<Uri> ResolveRequestUriAsync(
        HttpApiConnectorInstance instance,
        CancellationToken cancellationToken = default)
    {
        var destination = new Uri(instance.DestinationUrl);
        var allowPrivateDestination = instance.NetworkPathKind == HttpApiNetworkPathKind.ProvisionedCustomerRoute;
        ValidateUri(destination, "destination", blockPrivateAddresses: !allowPrivateDestination);

        if (instance.NetworkPathKind == HttpApiNetworkPathKind.PublicHttps)
        {
            if (!string.IsNullOrWhiteSpace(instance.ProvisionedRouteId))
            {
                throw new InvalidOperationException(
                    "PublicHttps destinations must not specify a ProvisionedRouteId (no route fallback).");
            }

            await EnsurePublicHostNotPrivateAsync(destination.IdnHost, cancellationToken);
            return destination;
        }

        if (string.IsNullOrWhiteSpace(instance.ProvisionedRouteId))
        {
            throw new InvalidOperationException(
                "ProvisionedCustomerRoute requires an explicitly provisioned route id.");
        }

        var resolved = await _routes.ResolveAsync(
            instance.ProvisionedRouteId,
            destination,
            cancellationToken);

        if (resolved is null)
        {
            throw new InvalidOperationException(
                $"Provisioned route '{instance.ProvisionedRouteId}' is not configured. Failing closed (no private-network fallback).");
        }

        // Gateway itself must not be metadata/loopback; private gateway IPs are allowed only via config.
        ValidateUri(resolved.EffectiveRequestUri, "provisioned route", blockPrivateAddresses: false);
        return resolved.EffectiveRequestUri;
    }

    private void ValidateUri(Uri uri, string label, bool blockPrivateAddresses)
    {
        if (!string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException($"The {label} must use HTTPS.");
        }

        var host = uri.IdnHost;
        if (string.IsNullOrWhiteSpace(host))
        {
            throw new InvalidOperationException($"The {label} host is invalid.");
        }

        foreach (var denied in _options.DeniedHosts)
        {
            if (string.Equals(host, denied, StringComparison.OrdinalIgnoreCase) ||
                host.EndsWith("." + denied, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException(
                    $"The {label} host '{host}' is blocked by destination policy.");
            }
        }

        if (blockPrivateAddresses && IPAddress.TryParse(host, out var ip) && IsBlockedIp(ip))
        {
            throw new InvalidOperationException(
                $"The {label} uses a blocked address range. Use a provisioned customer route for private APIs.");
        }
    }

    private static async Task EnsurePublicHostNotPrivateAsync(string host, CancellationToken cancellationToken)
    {
        if (IPAddress.TryParse(host, out _))
        {
            return;
        }

        IPAddress[] addresses;
        try
        {
            addresses = await Dns.GetHostAddressesAsync(host, cancellationToken);
        }
        catch (SocketException ex)
        {
            throw new InvalidOperationException($"Unable to resolve destination host '{host}'.", ex);
        }

        if (addresses.Any(IsBlockedIp))
        {
            throw new InvalidOperationException(
                $"PublicHttps destination '{host}' resolves to a private or link-local address. Use ProvisionedCustomerRoute.");
        }
    }

    private static bool IsBlockedIp(IPAddress ip)
    {
        if (IPAddress.IsLoopback(ip) || ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal)
        {
            return true;
        }

        if (ip.AddressFamily == AddressFamily.InterNetwork)
        {
            var bytes = ip.GetAddressBytes();
            // 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16
            if (bytes[0] == 10) return true;
            if (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) return true;
            if (bytes[0] == 192 && bytes[1] == 168) return true;
            if (bytes[0] == 169 && bytes[1] == 254) return true;
        }

        return false;
    }
}

public sealed class ConfigProvisionedRouteResolver : IProvisionedRouteResolver
{
    private readonly HttpApiConnectorOptions _options;

    public ConfigProvisionedRouteResolver(IOptions<HttpApiConnectorOptions> options) =>
        _options = options.Value;

    public Task<ProvisionedRouteResolution?> ResolveAsync(
        string provisionedRouteId,
        Uri destinationUrl,
        CancellationToken cancellationToken = default)
    {
        if (!_options.ProvisionedRoutes.TryGetValue(provisionedRouteId, out var gateway) ||
            string.IsNullOrWhiteSpace(gateway))
        {
            return Task.FromResult<ProvisionedRouteResolution?>(null);
        }

        if (!Uri.TryCreate(gateway.Trim(), UriKind.Absolute, out var gatewayUri) ||
            !string.Equals(gatewayUri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
        {
            return Task.FromResult<ProvisionedRouteResolution?>(null);
        }

        // Gateway is an HTTPS egress that receives the original destination as the request URI
        // when it equals the destination; otherwise combine gateway base + destination path/query.
        if (string.Equals(gatewayUri.AbsoluteUri.TrimEnd('/'), destinationUrl.AbsoluteUri.TrimEnd('/'), StringComparison.OrdinalIgnoreCase))
        {
            return Task.FromResult<ProvisionedRouteResolution?>(new ProvisionedRouteResolution(destinationUrl));
        }

        var combined = new Uri(gatewayUri, destinationUrl.PathAndQuery);
        return Task.FromResult<ProvisionedRouteResolution?>(new ProvisionedRouteResolution(combined));
    }
}
