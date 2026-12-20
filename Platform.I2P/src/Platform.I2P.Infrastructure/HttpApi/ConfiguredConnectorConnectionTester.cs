using System.Net;
using System.Net.Sockets;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;

namespace Platform.I2P.Infrastructure.HttpApi;

/// <summary>
/// Sends a server-side GET to a configured connector endpoint to check that it responds.
/// Redirects are not followed, and destinations blocked by policy are never contacted.
/// </summary>
public sealed class ConfiguredConnectorConnectionTester : IConfiguredConnectorConnectionTester
{
    public const string HttpClientName = "i2p-configured-connector-test";

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly HttpApiConnectorOptions _options;
    private readonly ILogger<ConfiguredConnectorConnectionTester> _logger;

    public ConfiguredConnectorConnectionTester(
        IHttpClientFactory httpClientFactory,
        IOptions<HttpApiConnectorOptions> options,
        ILogger<ConfiguredConnectorConnectionTester> logger)
    {
        _httpClientFactory = httpClientFactory;
        _options = options.Value;
        _logger = logger;
    }

    public async Task<ConnectionTestOutcome> TestAsync(Uri target, CancellationToken cancellationToken = default)
    {
        var blocked = await FindPolicyBlockAsync(target, cancellationToken);
        if (blocked is not null)
        {
            return new ConnectionTestOutcome(false, blocked);
        }

        var client = _httpClientFactory.CreateClient(HttpClientName);
        using var request = new HttpRequestMessage(HttpMethod.Get, target);

        _logger.LogInformation("Configured connector test GET to host {Host}", target.IdnHost);

        try
        {
            using var response = await client.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);

            var status = (int)response.StatusCode;
            if (status >= 500)
            {
                return new ConnectionTestOutcome(false, $"The endpoint at {target.IdnHost} responded with HTTP {status}.", status);
            }

            return new ConnectionTestOutcome(true, $"The endpoint at {target.IdnHost} responded with HTTP {status}.", status);
        }
        catch (HttpRequestException ex)
        {
            _logger.LogWarning("Configured connector test to host {Host} failed: {Reason}", target.IdnHost, ex.HttpRequestError);
            return new ConnectionTestOutcome(false, $"The endpoint at {target.IdnHost} could not be reached.");
        }
        catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return new ConnectionTestOutcome(false, $"The endpoint at {target.IdnHost} did not respond before the timeout.");
        }
    }

    private async Task<string?> FindPolicyBlockAsync(Uri target, CancellationToken cancellationToken)
    {
        if (!string.Equals(target.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
        {
            return "Connection tests require an HTTPS endpoint.";
        }

        var host = target.IdnHost;
        if (string.IsNullOrWhiteSpace(host))
        {
            return "The endpoint host is invalid.";
        }

        foreach (var denied in _options.DeniedHosts)
        {
            if (string.Equals(host, denied, StringComparison.OrdinalIgnoreCase) ||
                host.EndsWith("." + denied, StringComparison.OrdinalIgnoreCase))
            {
                return $"The endpoint host '{host}' is blocked by destination policy.";
            }
        }

        if (IPAddress.TryParse(host, out var literal))
        {
            return IsBlockedIp(literal)
                ? $"The endpoint host '{host}' uses a blocked address range."
                : null;
        }

        try
        {
            var addresses = await Dns.GetHostAddressesAsync(host, cancellationToken);
            if (addresses.Length == 0)
            {
                return $"Unable to resolve endpoint host '{host}'.";
            }

            if (addresses.Any(IsBlockedIp))
            {
                return $"The endpoint host '{host}' resolves to a private or link-local address.";
            }
        }
        catch (SocketException)
        {
            return $"Unable to resolve endpoint host '{host}'.";
        }

        return null;
    }

    private static bool IsBlockedIp(IPAddress ip)
    {
        if (IPAddress.IsLoopback(ip) || ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal || ip.IsIPv6UniqueLocal)
        {
            return true;
        }

        if (ip.IsIPv4MappedToIPv6)
        {
            ip = ip.MapToIPv4();
        }

        if (ip.AddressFamily == AddressFamily.InterNetwork)
        {
            var bytes = ip.GetAddressBytes();
            if (bytes[0] == 0 || bytes[0] == 10) return true;
            if (bytes[0] == 100 && bytes[1] >= 64 && bytes[1] <= 127) return true;
            if (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) return true;
            if (bytes[0] == 192 && bytes[1] == 168) return true;
            if (bytes[0] == 169 && bytes[1] == 254) return true;
        }

        return false;
    }
}

public static class ConfiguredConnectorConnectionTesterExtensions
{
    private static async ValueTask<Stream> ConnectToAllowedAddressAsync(
        SocketsHttpConnectionContext context,
        CancellationToken cancellationToken)
    {
        var addresses = await Dns.GetHostAddressesAsync(context.DnsEndPoint.Host, cancellationToken);
        var allowed = addresses.Where(ip =>
            !(IPAddress.IsLoopback(ip) || ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal || ip.IsIPv6UniqueLocal) &&
            !IsPrivateV4(ip)).ToArray();

        if (allowed.Length == 0 || allowed.Length != addresses.Length)
        {
            throw new HttpRequestException("The endpoint resolves to a blocked address.");
        }

        var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
        try
        {
            await socket.ConnectAsync(allowed, context.DnsEndPoint.Port, cancellationToken);
            return new NetworkStream(socket, ownsSocket: true);
        }
        catch
        {
            socket.Dispose();
            throw;
        }
    }

    private static bool IsPrivateV4(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6)
        {
            ip = ip.MapToIPv4();
        }

        if (ip.AddressFamily != AddressFamily.InterNetwork)
        {
            return false;
        }

        var bytes = ip.GetAddressBytes();
        return bytes[0] == 0 || bytes[0] == 10 ||
               (bytes[0] == 100 && bytes[1] >= 64 && bytes[1] <= 127) ||
               (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) ||
               (bytes[0] == 192 && bytes[1] == 168) ||
               (bytes[0] == 169 && bytes[1] == 254);
    }

    public static IServiceCollection AddConfiguredConnectorConnectionTester(this IServiceCollection services)
    {
        services.AddHttpClient(ConfiguredConnectorConnectionTester.HttpClientName)
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                AllowAutoRedirect = false,
                UseCookies = false,
                ConnectCallback = ConnectToAllowedAddressAsync
            })
            .ConfigureHttpClient((sp, client) =>
            {
                var options = sp.GetRequiredService<IOptions<HttpApiConnectorOptions>>().Value;
                client.Timeout = TimeSpan.FromSeconds(Math.Max(1, options.TimeoutSeconds));
            });

        services.AddScoped<IConfiguredConnectorConnectionTester, ConfiguredConnectorConnectionTester>();
        return services;
    }
}
