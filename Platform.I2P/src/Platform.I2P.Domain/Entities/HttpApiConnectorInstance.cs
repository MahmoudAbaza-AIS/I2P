using System.Security.Cryptography;
using System.Text;
using Platform.I2P.Domain.ValueObjects;

namespace Platform.I2P.Domain.Entities;

public enum HttpApiConnectorStatus
{
    Draft = 0,
    PendingApproval = 1,
    Approved = 2,
    Active = 3,
    Disabled = 4
}

public enum HttpApiSourceKind
{
    OpenApiCatalog = 0,
    Manual = 1
}

public enum HttpApiAuthScheme
{
    None = 0,
    BearerToken = 1,
    ApiKeyHeader = 2,
    OAuth2ClientCredentials = 3
}

public enum HttpApiNetworkPathKind
{
    PublicHttps = 0,
    ProvisionedCustomerRoute = 1
}

public enum HttpApiQueryValueSource
{
    Literal = 0,
    SecretRef = 1
}

/// <summary>
/// Runnable HTTP API connector instance (SQL). Separate from the passive Mongo OpenAPI catalog.
/// </summary>
public sealed class HttpApiConnectorInstance
{
    public Guid Id { get; private set; }
    public string TenantId { get; private set; }
    public string Name { get; private set; }
    public HttpApiConnectorStatus Status { get; private set; }
    public HttpApiSourceKind SourceKind { get; private set; }
    public Guid? ApiConnectorId { get; private set; }
    public string OperationMethod { get; private set; }
    public string OperationPath { get; private set; }
    public string DestinationUrl { get; private set; }
    public string HttpMethod { get; private set; }
    public string QueryParametersJson { get; private set; }
    public HttpApiAuthScheme AuthScheme { get; private set; }
    public string? CredentialSecretReference { get; private set; }
    public string? ApiKeyHeaderName { get; private set; }
    public string? TokenEndpointUrl { get; private set; }
    public HttpApiNetworkPathKind NetworkPathKind { get; private set; }
    public string? ProvisionedRouteId { get; private set; }
    public string? ApprovalFingerprint { get; private set; }
    public DateTimeOffset? ApprovedAtUtc { get; private set; }
    public string? ApprovedBy { get; private set; }
    public DateTimeOffset? LastTestedAtUtc { get; private set; }
    public int? LastTestStatusCode { get; private set; }
    public string? LastTestContentType { get; private set; }
    public string? LastTestMappingOutline { get; private set; }
    public bool LastTestSucceeded { get; private set; }
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public string CreatedBy { get; private set; }
    public DateTimeOffset? UpdatedAtUtc { get; private set; }

    private HttpApiConnectorInstance()
    {
        TenantId = string.Empty;
        Name = string.Empty;
        OperationMethod = "GET";
        OperationPath = "/";
        DestinationUrl = string.Empty;
        HttpMethod = "GET";
        QueryParametersJson = "[]";
        CreatedBy = string.Empty;
    }

    public static HttpApiConnectorInstance CreateDraft(
        string tenantId,
        string name,
        HttpApiSourceKind sourceKind,
        string operationMethod,
        string operationPath,
        string destinationUrl,
        IReadOnlyList<HttpApiQueryParameterConfig> queryParameters,
        HttpApiAuthScheme authScheme,
        HttpApiNetworkPathKind networkPathKind,
        string createdBy,
        Guid? apiConnectorId = null,
        string? credentialSecretReference = null,
        string? apiKeyHeaderName = null,
        string? tokenEndpointUrl = null,
        string? provisionedRouteId = null,
        Guid? id = null,
        DateTimeOffset? createdAtUtc = null)
    {
        var instance = new HttpApiConnectorInstance
        {
            Id = id ?? Guid.NewGuid(),
            TenantId = Require(tenantId, nameof(tenantId), 100),
            Name = Require(name, nameof(name), 200),
            Status = HttpApiConnectorStatus.Draft,
            SourceKind = sourceKind,
            ApiConnectorId = apiConnectorId,
            CreatedBy = Require(createdBy, nameof(createdBy), 200),
            CreatedAtUtc = createdAtUtc ?? DateTimeOffset.UtcNow,
            QueryParametersJson = "[]"
        };

        instance.ApplyConfiguration(
            operationMethod,
            operationPath,
            destinationUrl,
            queryParameters,
            authScheme,
            networkPathKind,
            credentialSecretReference,
            apiKeyHeaderName,
            tokenEndpointUrl,
            provisionedRouteId,
            invalidateApproval: false);

        if (sourceKind == HttpApiSourceKind.OpenApiCatalog && apiConnectorId is null)
        {
            throw new ArgumentException("ApiConnectorId is required for OpenApiCatalog source.", nameof(apiConnectorId));
        }

        return instance;
    }

    public bool BelongsToTenant(string tenantId) =>
        string.Equals(TenantId, tenantId, StringComparison.Ordinal);

    public void UpdateDraftConfiguration(
        string name,
        string operationMethod,
        string operationPath,
        string destinationUrl,
        IReadOnlyList<HttpApiQueryParameterConfig> queryParameters,
        HttpApiAuthScheme authScheme,
        HttpApiNetworkPathKind networkPathKind,
        string? credentialSecretReference,
        string? apiKeyHeaderName,
        string? tokenEndpointUrl,
        string? provisionedRouteId)
    {
        if (Status is HttpApiConnectorStatus.PendingApproval)
        {
            throw new InvalidOperationException("Cannot edit while approval is pending. Reject or wait for a decision first.");
        }

        Name = Require(name, nameof(name), 200);
        ApplyConfiguration(
            operationMethod,
            operationPath,
            destinationUrl,
            queryParameters,
            authScheme,
            networkPathKind,
            credentialSecretReference,
            apiKeyHeaderName,
            tokenEndpointUrl,
            provisionedRouteId,
            invalidateApproval: true);
        UpdatedAtUtc = DateTimeOffset.UtcNow;
    }

    public void RequestApproval()
    {
        EnsureEditableLifecycle();
        ValidateReadyForApproval();
        Status = HttpApiConnectorStatus.PendingApproval;
        UpdatedAtUtc = DateTimeOffset.UtcNow;
    }

    public void Approve(string approvedBy)
    {
        if (Status != HttpApiConnectorStatus.PendingApproval)
        {
            throw new InvalidOperationException("Only pending instances can be approved.");
        }

        ValidateReadyForApproval();
        ApprovedBy = Require(approvedBy, nameof(approvedBy), 200);
        ApprovedAtUtc = DateTimeOffset.UtcNow;
        ApprovalFingerprint = ComputeApprovalFingerprint();
        Status = HttpApiConnectorStatus.Approved;
        UpdatedAtUtc = DateTimeOffset.UtcNow;
    }

    public void Reject()
    {
        if (Status != HttpApiConnectorStatus.PendingApproval)
        {
            throw new InvalidOperationException("Only pending instances can be rejected.");
        }

        Status = HttpApiConnectorStatus.Draft;
        ApprovalFingerprint = null;
        ApprovedAtUtc = null;
        ApprovedBy = null;
        UpdatedAtUtc = DateTimeOffset.UtcNow;
    }

    public void RecordTestResult(
        int statusCode,
        string? contentType,
        string? mappingOutline,
        bool succeeded)
    {
        if (Status is not (HttpApiConnectorStatus.Approved or HttpApiConnectorStatus.Active))
        {
            throw new InvalidOperationException("Test is only allowed for Approved or Active instances.");
        }

        EnsureApprovalFingerprintIntact();
        LastTestedAtUtc = DateTimeOffset.UtcNow;
        LastTestStatusCode = statusCode;
        LastTestContentType = Truncate(contentType, 200);
        LastTestMappingOutline = Truncate(mappingOutline, 4000);
        LastTestSucceeded = succeeded;
        UpdatedAtUtc = DateTimeOffset.UtcNow;
    }

    public void Activate()
    {
        if (Status != HttpApiConnectorStatus.Approved)
        {
            throw new InvalidOperationException("Only Approved instances can be activated.");
        }

        EnsureApprovalFingerprintIntact();
        if (!LastTestSucceeded || LastTestedAtUtc is null)
        {
            throw new InvalidOperationException("A successful test against the approved destination is required before activation.");
        }

        Status = HttpApiConnectorStatus.Active;
        UpdatedAtUtc = DateTimeOffset.UtcNow;
    }

    public void Deactivate()
    {
        if (Status is not (HttpApiConnectorStatus.Active or HttpApiConnectorStatus.Approved))
        {
            throw new InvalidOperationException("Only Approved or Active instances can be deactivated.");
        }

        Status = HttpApiConnectorStatus.Disabled;
        UpdatedAtUtc = DateTimeOffset.UtcNow;
    }

    public bool CanExecuteOutbound =>
        Status is HttpApiConnectorStatus.Approved or HttpApiConnectorStatus.Active
        && ApprovalFingerprint == ComputeApprovalFingerprint();

    public string ComputeApprovalFingerprint() =>
        ComputeFingerprint(
            DestinationUrl,
            HttpMethod,
            AuthScheme.ToString(),
            CredentialSecretReference,
            TokenEndpointUrl,
            NetworkPathKind.ToString(),
            ProvisionedRouteId);

    public IReadOnlyList<HttpApiQueryParameterConfig> GetQueryParameters() =>
        HttpApiQueryParameterConfig.ParseJson(QueryParametersJson);

    private void ApplyConfiguration(
        string operationMethod,
        string operationPath,
        string destinationUrl,
        IReadOnlyList<HttpApiQueryParameterConfig> queryParameters,
        HttpApiAuthScheme authScheme,
        HttpApiNetworkPathKind networkPathKind,
        string? credentialSecretReference,
        string? apiKeyHeaderName,
        string? tokenEndpointUrl,
        string? provisionedRouteId,
        bool invalidateApproval)
    {
        var method = Require(operationMethod, nameof(operationMethod), 16).ToUpperInvariant();
        if (!string.Equals(method, "GET", StringComparison.Ordinal))
        {
            throw new ArgumentException("v1 supports GET only.", nameof(operationMethod));
        }

        if (!Uri.TryCreate(destinationUrl?.Trim(), UriKind.Absolute, out var destination) ||
            !string.Equals(destination.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("DestinationUrl must be an absolute HTTPS URL.", nameof(destinationUrl));
        }

        OperationMethod = method;
        OperationPath = Require(operationPath, nameof(operationPath), 2000);
        DestinationUrl = destination.AbsoluteUri;
        HttpMethod = "GET";
        QueryParametersJson = HttpApiQueryParameterConfig.ToJson(queryParameters ?? Array.Empty<HttpApiQueryParameterConfig>());
        AuthScheme = authScheme;
        NetworkPathKind = networkPathKind;

        if (authScheme == HttpApiAuthScheme.None)
        {
            CredentialSecretReference = null;
            ApiKeyHeaderName = null;
            TokenEndpointUrl = null;
        }
        else
        {
            CredentialSecretReference = Require(credentialSecretReference, nameof(credentialSecretReference), 500);
            ApiKeyHeaderName = authScheme == HttpApiAuthScheme.ApiKeyHeader
                ? Require(apiKeyHeaderName, nameof(apiKeyHeaderName), 200)
                : null;

            if (authScheme == HttpApiAuthScheme.OAuth2ClientCredentials)
            {
                if (!Uri.TryCreate(tokenEndpointUrl?.Trim(), UriKind.Absolute, out var tokenUri) ||
                    !string.Equals(tokenUri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
                {
                    throw new ArgumentException(
                        "TokenEndpointUrl must be an absolute HTTPS URL for OAuth2 client credentials.",
                        nameof(tokenEndpointUrl));
                }

                TokenEndpointUrl = tokenUri.AbsoluteUri;
            }
            else
            {
                TokenEndpointUrl = null;
            }
        }

        if (networkPathKind == HttpApiNetworkPathKind.ProvisionedCustomerRoute)
        {
            ProvisionedRouteId = Require(provisionedRouteId, nameof(provisionedRouteId), 200);
        }
        else
        {
            ProvisionedRouteId = null;
        }

        if (invalidateApproval)
        {
            InvalidateApprovalIfNeeded();
        }
    }

    private void InvalidateApprovalIfNeeded()
    {
        if (Status is HttpApiConnectorStatus.Draft or HttpApiConnectorStatus.Disabled)
        {
            ApprovalFingerprint = null;
            ApprovedAtUtc = null;
            ApprovedBy = null;
            return;
        }

        var current = ComputeApprovalFingerprint();
        if (!string.Equals(ApprovalFingerprint, current, StringComparison.Ordinal))
        {
            Status = HttpApiConnectorStatus.Draft;
            ApprovalFingerprint = null;
            ApprovedAtUtc = null;
            ApprovedBy = null;
            LastTestSucceeded = false;
            LastTestedAtUtc = null;
            LastTestStatusCode = null;
            LastTestContentType = null;
            LastTestMappingOutline = null;
        }
    }

    private void EnsureEditableLifecycle()
    {
        if (Status is HttpApiConnectorStatus.Active)
        {
            throw new InvalidOperationException("Deactivate before requesting a new approval.");
        }
    }

    private void ValidateReadyForApproval()
    {
        if (!string.Equals(HttpMethod, "GET", StringComparison.Ordinal))
        {
            throw new InvalidOperationException("v1 supports GET only.");
        }

        if (AuthScheme != HttpApiAuthScheme.None && string.IsNullOrWhiteSpace(CredentialSecretReference))
        {
            throw new InvalidOperationException("CredentialSecretReference is required for the selected auth scheme.");
        }

        if (AuthScheme == HttpApiAuthScheme.OAuth2ClientCredentials && string.IsNullOrWhiteSpace(TokenEndpointUrl))
        {
            throw new InvalidOperationException("TokenEndpointUrl is required for OAuth2 client credentials.");
        }

        if (NetworkPathKind == HttpApiNetworkPathKind.ProvisionedCustomerRoute &&
            string.IsNullOrWhiteSpace(ProvisionedRouteId))
        {
            throw new InvalidOperationException("ProvisionedRouteId is required for ProvisionedCustomerRoute.");
        }
    }

    private void EnsureApprovalFingerprintIntact()
    {
        if (!string.Equals(ApprovalFingerprint, ComputeApprovalFingerprint(), StringComparison.Ordinal))
        {
            throw new InvalidOperationException(
                "Approval is no longer valid because destination, credentials, or network path changed.");
        }
    }

    private static string ComputeFingerprint(params string?[] parts)
    {
        var material = string.Join('\n', parts.Select(p => p?.Trim() ?? string.Empty));
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(material));
        return Convert.ToHexString(hash);
    }

    private static string Require(string? value, string name, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            throw new ArgumentException($"{name} is required.", name);
        }

        var trimmed = value.Trim();
        if (trimmed.Length > maxLength)
        {
            throw new ArgumentException($"{name} must be {maxLength} characters or fewer.", name);
        }

        return trimmed;
    }

    private static string? Truncate(string? value, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        var trimmed = value.Trim();
        return trimmed.Length <= maxLength ? trimmed : trimmed[..maxLength];
    }
}
