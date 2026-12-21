using System.Text.Json;
using Platform.I2P.Application.Ports;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Domain.Exceptions;

namespace Platform.I2P.Application.HttpApiConnectors;

internal static class HttpApiConnectorDuplicates
{
    private static readonly SemaphoreSlim Gate = new(1, 1);

    public static Task EnterAsync(CancellationToken cancellationToken) =>
        Gate.WaitAsync(cancellationToken);

    public static void Exit() => Gate.Release();

    public static async Task EnsureUniqueAsync(
        IHttpApiConnectorInstanceRepository repository,
        HttpApiConnectorInstance candidate,
        Guid? excludedId,
        CancellationToken cancellationToken)
    {
        var fingerprint = Fingerprint(candidate);
        var existing = await repository.ListForTenantAsync(candidate.TenantId, cancellationToken);
        if (existing.Any(item =>
                item.Id != excludedId &&
                string.Equals(Fingerprint(item), fingerprint, StringComparison.Ordinal)))
        {
            throw new DuplicateConnectorException(DuplicateConnectorException.ConnectorMessage);
        }
    }

    private static string Fingerprint(HttpApiConnectorInstance instance) =>
        JsonSerializer.Serialize(new
        {
            SourceKind = instance.SourceKind.ToString(),
            instance.ApiConnectorId,
            OperationMethod = instance.OperationMethod.Trim().ToUpperInvariant(),
            OperationPath = instance.OperationPath.Trim(),
            DestinationUrl = instance.DestinationUrl.Trim(),
            instance.QueryParametersJson,
            AuthScheme = instance.AuthScheme.ToString(),
            instance.CredentialSecretReference,
            instance.ApiKeyHeaderName,
            instance.TokenEndpointUrl,
            NetworkPathKind = instance.NetworkPathKind.ToString(),
            instance.ProvisionedRouteId
        });
}
