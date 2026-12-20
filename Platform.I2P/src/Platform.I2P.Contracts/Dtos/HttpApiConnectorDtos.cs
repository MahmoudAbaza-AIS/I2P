namespace Platform.I2P.Contracts.Dtos;

public sealed record HttpApiConnectorListItemDto(
    Guid Id,
    string Name,
    string Status,
    string SourceKind,
    string HttpMethod,
    string DestinationHost,
    string NetworkPathKind,
    string AuthScheme,
    bool LastTestSucceeded,
    DateTimeOffset CreatedAtUtc,
    DateTimeOffset? UpdatedAtUtc);

public sealed record HttpApiQueryParameterDto(
    string Name,
    string ValueSource,
    string ValueOrSecretRef,
    bool Required);

public sealed record HttpApiConnectorDetailDto(
    Guid Id,
    string TenantId,
    string Name,
    string Status,
    string SourceKind,
    Guid? ApiConnectorId,
    string OperationMethod,
    string OperationPath,
    string DestinationUrl,
    string HttpMethod,
    IReadOnlyList<HttpApiQueryParameterDto> QueryParameters,
    string AuthScheme,
    string? CredentialSecretReference,
    string? ApiKeyHeaderName,
    string? TokenEndpointUrl,
    string NetworkPathKind,
    string? ProvisionedRouteId,
    bool HasValidApproval,
    DateTimeOffset? ApprovedAtUtc,
    string? ApprovedBy,
    DateTimeOffset? LastTestedAtUtc,
    int? LastTestStatusCode,
    string? LastTestContentType,
    string? LastTestMappingOutline,
    bool LastTestSucceeded,
    DateTimeOffset CreatedAtUtc,
    string CreatedBy,
    DateTimeOffset? UpdatedAtUtc);

public sealed record CreateHttpApiConnectorDraftRequest(
    string Name,
    string SourceKind,
    Guid? ApiConnectorId,
    string OperationMethod,
    string OperationPath,
    string DestinationUrl,
    IReadOnlyList<HttpApiQueryParameterDto>? QueryParameters,
    string AuthScheme,
    string? CredentialSecretReference,
    string? ApiKeyHeaderName,
    string? TokenEndpointUrl,
    string NetworkPathKind,
    string? ProvisionedRouteId);

public sealed record UpdateHttpApiConnectorDraftRequest(
    string Name,
    string OperationMethod,
    string OperationPath,
    string DestinationUrl,
    IReadOnlyList<HttpApiQueryParameterDto>? QueryParameters,
    string AuthScheme,
    string? CredentialSecretReference,
    string? ApiKeyHeaderName,
    string? TokenEndpointUrl,
    string NetworkPathKind,
    string? ProvisionedRouteId);

public sealed record HttpApiConnectorIdDto(Guid Id);

public sealed record HttpApiConnectorTestResultDto(
    Guid Id,
    int StatusCode,
    string? ContentType,
    long ResponseBytes,
    string? MappingOutline,
    bool Succeeded,
    string? Message);

public sealed record HttpApiConnectorMappingPreviewDto(
    Guid Id,
    DateTimeOffset? LastTestedAtUtc,
    int? StatusCode,
    string? ContentType,
    string? MappingOutline,
    bool LastTestSucceeded);
