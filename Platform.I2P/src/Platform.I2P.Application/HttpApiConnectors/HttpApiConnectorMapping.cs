using Platform.I2P.Contracts.Dtos;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Domain.ValueObjects;

namespace Platform.I2P.Application.HttpApiConnectors;

internal static class HttpApiConnectorMapping
{
    public static HttpApiConnectorListItemDto ToListItem(HttpApiConnectorInstance instance)
    {
        var host = Uri.TryCreate(instance.DestinationUrl, UriKind.Absolute, out var uri)
            ? uri.IdnHost
            : instance.DestinationUrl;

        return new HttpApiConnectorListItemDto(
            instance.Id,
            instance.Name,
            instance.Status.ToString(),
            instance.SourceKind.ToString(),
            instance.HttpMethod,
            host,
            instance.NetworkPathKind.ToString(),
            instance.AuthScheme.ToString(),
            instance.LastTestSucceeded,
            instance.CreatedAtUtc,
            instance.UpdatedAtUtc);
    }

    public static HttpApiConnectorDetailDto ToDetail(HttpApiConnectorInstance instance) =>
        new(
            instance.Id,
            instance.TenantId,
            instance.Name,
            instance.Status.ToString(),
            instance.SourceKind.ToString(),
            instance.ApiConnectorId,
            instance.OperationMethod,
            instance.OperationPath,
            instance.DestinationUrl,
            instance.HttpMethod,
            instance.GetQueryParameters()
                .Select(p => new HttpApiQueryParameterDto(
                    p.Name,
                    p.ValueSource.ToString(),
                    p.ValueOrSecretRef,
                    p.Required))
                .ToList(),
            instance.AuthScheme.ToString(),
            instance.CredentialSecretReference,
            instance.ApiKeyHeaderName,
            instance.TokenEndpointUrl,
            instance.NetworkPathKind.ToString(),
            instance.ProvisionedRouteId,
            instance.CanExecuteOutbound,
            instance.ApprovedAtUtc,
            instance.ApprovedBy,
            instance.LastTestedAtUtc,
            instance.LastTestStatusCode,
            instance.LastTestContentType,
            instance.LastTestMappingOutline,
            instance.LastTestSucceeded,
            instance.CreatedAtUtc,
            instance.CreatedBy,
            instance.UpdatedAtUtc);

    public static IReadOnlyList<HttpApiQueryParameterConfig> ToQueryConfigs(
        IReadOnlyList<HttpApiQueryParameterDto>? parameters) =>
        (parameters ?? Array.Empty<HttpApiQueryParameterDto>())
        .Select(p => new HttpApiQueryParameterConfig(
            p.Name,
            Enum.Parse<HttpApiQueryValueSource>(p.ValueSource, ignoreCase: true),
            p.ValueOrSecretRef,
            p.Required))
        .ToList();

    public static HttpApiSourceKind ParseSourceKind(string value) =>
        Enum.Parse<HttpApiSourceKind>(value, ignoreCase: true);

    public static HttpApiAuthScheme ParseAuthScheme(string value) =>
        Enum.Parse<HttpApiAuthScheme>(value, ignoreCase: true);

    public static HttpApiNetworkPathKind ParseNetworkPath(string value) =>
        Enum.Parse<HttpApiNetworkPathKind>(value, ignoreCase: true);
}
