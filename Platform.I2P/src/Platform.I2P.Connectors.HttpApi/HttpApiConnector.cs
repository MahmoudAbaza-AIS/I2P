using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Domain.ValueObjects;

namespace Platform.I2P.Connectors.HttpApi;

/// <summary>
/// Generic HTTP GET executor for configured customer API instances.
/// Destination policy and approval gates are enforced before any send.
/// </summary>
public sealed class HttpApiConnector : IHttpApiConnector
{
    public const string HttpClientName = "i2p-http-api-connector";

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IDestinationPolicy _destinationPolicy;
    private readonly ISecretsProvider _secrets;
    private readonly IAccessTokenProvider _tokens;
    private readonly HttpApiConnectorOptions _options;
    private readonly ILogger<HttpApiConnector> _logger;

    public HttpApiConnector(
        IHttpClientFactory httpClientFactory,
        IDestinationPolicy destinationPolicy,
        ISecretsProvider secrets,
        IAccessTokenProvider tokens,
        IOptions<HttpApiConnectorOptions> options,
        ILogger<HttpApiConnector> logger)
    {
        _httpClientFactory = httpClientFactory;
        _destinationPolicy = destinationPolicy;
        _secrets = secrets;
        _tokens = tokens;
        _options = options.Value;
        _logger = logger;
    }

    public async Task<HttpApiConnectorExecutionResult> TestGetAsync(
        HttpApiConnectorInstance instance,
        CancellationToken cancellationToken = default)
    {
        await _destinationPolicy.EnsureOutboundAllowedAsync(instance, cancellationToken);
        var requestUri = await _destinationPolicy.ResolveRequestUriAsync(instance, cancellationToken);
        requestUri = await AppendQueryAsync(requestUri, instance, cancellationToken);

        var client = _httpClientFactory.CreateClient(HttpClientName);
        using var request = new HttpRequestMessage(HttpMethod.Get, requestUri);
        await ApplyAuthAsync(request, instance, cancellationToken);

        _logger.LogInformation(
            "HttpApiConnector test GET to host {Host} for instance {InstanceId} (no body logged)",
            requestUri.IdnHost,
            instance.Id);

        using var response = await client.SendAsync(
            request,
            HttpCompletionOption.ResponseHeadersRead,
            cancellationToken);

        if ((int)response.StatusCode is >= 300 and < 400)
        {
            return new HttpApiConnectorExecutionResult(
                (int)response.StatusCode,
                response.Content.Headers.ContentType?.MediaType,
                0,
                null,
                false,
                "Redirects are disabled for v1 HTTP API connectors.");
        }

        var maxBytes = Math.Max(1024, _options.MaxResponseBytes);
        await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
        using var limited = new MemoryStream(maxBytes);
        var buffer = new byte[8192];
        long total = 0;
        while (true)
        {
            var read = await stream.ReadAsync(buffer.AsMemory(0, buffer.Length), cancellationToken);
            if (read == 0)
            {
                break;
            }

            total += read;
            if (total > maxBytes)
            {
                return new HttpApiConnectorExecutionResult(
                    (int)response.StatusCode,
                    response.Content.Headers.ContentType?.MediaType,
                    total,
                    null,
                    false,
                    $"Response exceeded MaxResponseBytes ({maxBytes}).");
            }

            limited.Write(buffer, 0, read);
        }

        var bytes = limited.ToArray();
        var contentType = response.Content.Headers.ContentType?.MediaType;
        string? outline = null;
        if (contentType is not null &&
            contentType.Contains("json", StringComparison.OrdinalIgnoreCase) &&
            bytes.Length > 0)
        {
            outline = BuildJsonOutline(bytes);
        }

        var succeeded = response.IsSuccessStatusCode && outline is not null;
        return new HttpApiConnectorExecutionResult(
            (int)response.StatusCode,
            contentType,
            bytes.Length,
            outline,
            succeeded,
            succeeded ? null : $"HTTP {(int)response.StatusCode}");
    }

    private async Task ApplyAuthAsync(
        HttpRequestMessage request,
        HttpApiConnectorInstance instance,
        CancellationToken cancellationToken)
    {
        switch (instance.AuthScheme)
        {
            case HttpApiAuthScheme.None:
                return;
            case HttpApiAuthScheme.BearerToken:
            {
                var token = await _tokens.GetAccessTokenAsync(
                    instance.CredentialSecretReference!,
                    cancellationToken);
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                return;
            }
            case HttpApiAuthScheme.ApiKeyHeader:
            {
                var value = await _secrets.GetSecretAsync(instance.CredentialSecretReference!, cancellationToken);
                if (string.IsNullOrWhiteSpace(value))
                {
                    throw new InvalidOperationException(
                        $"Secret '{instance.CredentialSecretReference}' could not be resolved.");
                }

                request.Headers.TryAddWithoutValidation(instance.ApiKeyHeaderName!, value);
                return;
            }
            case HttpApiAuthScheme.OAuth2ClientCredentials:
            {
                var token = await RequestClientCredentialsAsync(instance, cancellationToken);
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                return;
            }
            default:
                throw new InvalidOperationException($"Unsupported auth scheme '{instance.AuthScheme}'.");
        }
    }

    private async Task<string> RequestClientCredentialsAsync(
        HttpApiConnectorInstance instance,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(instance.TokenEndpointUrl))
        {
            throw new InvalidOperationException("TokenEndpointUrl is required for OAuth2 client credentials.");
        }

        // Token endpoint must already have been approved / policy-checked with the instance.
        var secretReference = instance.CredentialSecretReference!;
        var clientId = await _secrets.GetSecretAsync($"{secretReference}:client-id", cancellationToken)
            ?? await _secrets.GetSecretAsync($"{secretReference}:client_id", cancellationToken);
        var clientSecret = await _secrets.GetSecretAsync(secretReference, cancellationToken);
        if (string.IsNullOrWhiteSpace(clientId) || string.IsNullOrWhiteSpace(clientSecret))
        {
            throw new InvalidOperationException(
                $"Client credentials for '{secretReference}' are incomplete (need client-id + secret).");
        }

        var client = _httpClientFactory.CreateClient(HttpClientName);
        using var request = new HttpRequestMessage(HttpMethod.Post, instance.TokenEndpointUrl);
        var basic = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{clientId}:{clientSecret}"));
        request.Headers.Authorization = new AuthenticationHeaderValue("Basic", basic);
        request.Content = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["grant_type"] = "client_credentials"
        });

        using var response = await client.SendAsync(request, cancellationToken);
        if ((int)response.StatusCode is >= 300 and < 400)
        {
            throw new InvalidOperationException("Token endpoint returned a redirect; redirects are disabled.");
        }

        response.EnsureSuccessStatusCode();
        await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
        if (!doc.RootElement.TryGetProperty("access_token", out var tokenElement) ||
            tokenElement.ValueKind != JsonValueKind.String ||
            string.IsNullOrWhiteSpace(tokenElement.GetString()))
        {
            throw new InvalidOperationException("Token endpoint did not return access_token.");
        }

        return tokenElement.GetString()!;
    }

    private async Task<Uri> AppendQueryAsync(
        Uri requestUri,
        HttpApiConnectorInstance instance,
        CancellationToken cancellationToken)
    {
        var pairs = new List<string>();
        if (!string.IsNullOrEmpty(requestUri.Query) && requestUri.Query.Length > 1)
        {
            pairs.Add(requestUri.Query.TrimStart('?'));
        }

        foreach (var parameter in instance.GetQueryParameters())
        {
            string value;
            if (parameter.ValueSource == HttpApiQueryValueSource.SecretRef)
            {
                value = await _secrets.GetSecretAsync(parameter.ValueOrSecretRef, cancellationToken)
                    ?? throw new InvalidOperationException(
                        $"Query secret '{parameter.ValueOrSecretRef}' could not be resolved.");
            }
            else
            {
                value = parameter.ValueOrSecretRef;
            }

            pairs.Add($"{Uri.EscapeDataString(parameter.Name)}={Uri.EscapeDataString(value)}");
        }

        if (pairs.Count == 0)
        {
            return requestUri;
        }

        var builder = new UriBuilder(requestUri)
        {
            Query = string.Join('&', pairs)
        };
        return builder.Uri;
    }

    private static string BuildJsonOutline(byte[] bytes)
    {
        using var doc = JsonDocument.Parse(bytes);
        var paths = new List<string>();
        CollectPaths(doc.RootElement, "$", paths, depth: 0, maxDepth: 6, maxPaths: 80);
        return string.Join('\n', paths);
    }

    private static void CollectPaths(
        JsonElement element,
        string path,
        List<string> paths,
        int depth,
        int maxDepth,
        int maxPaths)
    {
        if (paths.Count >= maxPaths || depth > maxDepth)
        {
            return;
        }

        switch (element.ValueKind)
        {
            case JsonValueKind.Object:
                paths.Add($"{path}: object");
                foreach (var property in element.EnumerateObject())
                {
                    CollectPaths(property.Value, $"{path}.{property.Name}", paths, depth + 1, maxDepth, maxPaths);
                }

                break;
            case JsonValueKind.Array:
                paths.Add($"{path}: array");
                var index = 0;
                foreach (var item in element.EnumerateArray())
                {
                    if (index >= 3)
                    {
                        paths.Add($"{path}[*]: …");
                        break;
                    }

                    CollectPaths(item, $"{path}[{index}]", paths, depth + 1, maxDepth, maxPaths);
                    index++;
                }

                break;
            default:
                paths.Add($"{path}: {element.ValueKind.ToString().ToLowerInvariant()}");
                break;
        }
    }
}

public static class HttpApiConnectorServiceCollectionExtensions
{
    public static IServiceCollection AddHttpApiConnector(
        this IServiceCollection services,
        Microsoft.Extensions.Configuration.IConfiguration configuration)
    {
        services.AddOptions<HttpApiConnectorOptions>()
            .Bind(configuration.GetSection(HttpApiConnectorOptions.SectionName));

        services.AddHttpClient(HttpApiConnector.HttpClientName)
            .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler
            {
                AllowAutoRedirect = false
            })
            .ConfigureHttpClient((sp, client) =>
            {
                var options = sp.GetRequiredService<IOptions<HttpApiConnectorOptions>>().Value;
                client.Timeout = TimeSpan.FromSeconds(Math.Max(1, options.TimeoutSeconds));
            });

        services.AddScoped<IHttpApiConnector, HttpApiConnector>();
        return services;
    }
}
