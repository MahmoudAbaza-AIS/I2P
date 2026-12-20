using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using MediatR;
using Microsoft.Extensions.Logging;
using Platform.I2P.Application.Commands.HttpApiConnectors;
using Platform.I2P.Application.Connectors;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Application.Commands.ConfiguredConnectors;

/// <summary>
/// Test, Start, or Stop a row shown in the Connector Control Center.
/// Source is "configured", "http-api", or "catalog".
/// </summary>
public sealed record ConnectorActionCommand(string Source, Guid Id, string Action)
    : IRequest<ConnectorActionResultDto>;

public sealed class ConnectorActionHandler : IRequestHandler<ConnectorActionCommand, ConnectorActionResultDto>
{
    public const string ConfiguredSource = "configured";
    public const string HttpApiSource = "http-api";
    public const string CatalogSource = "catalog";

    private readonly IConfiguredConnectorRepository _configured;
    private readonly IHttpApiConnectorInstanceRepository _httpInstances;
    private readonly IApiConnectorRepository _catalog;
    private readonly IApiConnectorLifecycleRepository _catalogLifecycle;
    private readonly IConfiguredConnectorConnectionTester _tester;
    private readonly IMediator _mediator;
    private readonly HttpApiConnectorTestRateLimiter _rateLimiter;
    private readonly IAuditWriter _audit;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserContext _user;
    private readonly ILogger<ConnectorActionHandler> _logger;

    public ConnectorActionHandler(
        IConfiguredConnectorRepository configured,
        IHttpApiConnectorInstanceRepository httpInstances,
        IApiConnectorRepository catalog,
        IApiConnectorLifecycleRepository catalogLifecycle,
        IConfiguredConnectorConnectionTester tester,
        IMediator mediator,
        HttpApiConnectorTestRateLimiter rateLimiter,
        IAuditWriter audit,
        IUnitOfWork unitOfWork,
        ICurrentUserContext user,
        ILogger<ConnectorActionHandler> logger)
    {
        _configured = configured;
        _httpInstances = httpInstances;
        _catalog = catalog;
        _catalogLifecycle = catalogLifecycle;
        _tester = tester;
        _mediator = mediator;
        _rateLimiter = rateLimiter;
        _audit = audit;
        _unitOfWork = unitOfWork;
        _user = user;
        _logger = logger;
    }

    private string TenantId => string.IsNullOrWhiteSpace(_user.TenantId) ? "default" : _user.TenantId;
    private string Actor => string.IsNullOrWhiteSpace(_user.Subject) ? "unknown" : _user.Subject;

    public async Task<ConnectorActionResultDto> Handle(ConnectorActionCommand command, CancellationToken cancellationToken)
    {
        var source = command.Source.Trim().ToLowerInvariant();
        var action = command.Action.Trim().ToLowerInvariant();

        if (action is not ("test" or "start" or "stop"))
        {
            throw new InvalidOperationException("Action must be test, start, or stop.");
        }

        if (action == "test")
        {
            _rateLimiter.EnsureAllowed(TenantId);
        }

        var result = source switch
        {
            ConfiguredSource => await RunConfiguredAsync(command.Id, action, cancellationToken),
            HttpApiSource => await RunHttpApiAsync(command.Id, action, cancellationToken),
            CatalogSource => await RunCatalogAsync(command.Id, action, cancellationToken),
            _ => throw new InvalidOperationException("Connector source must be configured, http-api, or catalog.")
        };

        await AuditAsync(result, cancellationToken);
        return result;
    }

    private async Task<ConnectorActionResultDto> RunConfiguredAsync(Guid id, string action, CancellationToken ct)
    {
        var instance = await _configured.GetByIdForTenantAsync(id, TenantId, ct)
            ?? throw new KeyNotFoundException("Connector instance was not found.");

        var previous = instance.State;
        var valid = ParameterDocument.IsValid(instance.Type, instance.Parameters, instance.ParametersFormat, out var validationError);
        var target = ConnectorEndpoint.Resolve(instance.Type, instance.Parameters, instance.ParametersFormat);
        ConnectorActionResultDto result;

        switch (action)
        {
            case "test":
            {
                ConnectionTestOutcome outcome;
                if (!valid)
                {
                    outcome = new ConnectionTestOutcome(false, validationError);
                }
                else if (target is null)
                {
                    outcome = new ConnectionTestOutcome(
                        true,
                        "The configuration is valid. It does not contain an endpoint URL, so no connection was attempted.");
                }
                else
                {
                    outcome = await _tester.TestAsync(target, ct);
                }

                // A stopped connector stays stopped after a test; otherwise the test result sets the state.
                var updateState = instance.State != ConfiguredConnectorInstance.StoppedState;
                instance.RecordTest(outcome.Succeeded, outcome.Message, updateState);
                if (!updateState && !outcome.Succeeded)
                {
                    // keep stopped
                }

                result = Result(id, ConfiguredSource, action, outcome.Succeeded, instance.State,
                    outcome.Succeeded ? (target is null ? "test-configuration-valid" : "test-succeeded") : "test-failed",
                    outcome.Message,
                    instance.InstanceId,
                    previous);
                break;
            }
            case "start":
            {
                if (instance.State == ConfiguredConnectorInstance.ConnectedState)
                {
                    result = Result(id, ConfiguredSource, action, true, instance.State, "already-started",
                        $"Connector '{instance.InstanceId}' is already started.", instance.InstanceId, previous);
                    break;
                }

                if (!valid)
                {
                    result = Result(id, ConfiguredSource, action, false, instance.State, "configuration-invalid",
                        $"The configuration must be valid before the connector can start. {validationError}",
                        instance.InstanceId, previous);
                    break;
                }

                if (target is not null && target.Scheme != Uri.UriSchemeHttps && target.Scheme != Uri.UriSchemeHttp)
                {
                    result = Result(id, ConfiguredSource, action, false, instance.State, "configuration-invalid",
                        "The endpoint must use HTTP or HTTPS.", instance.InstanceId, previous);
                    break;
                }

                instance.ChangeState(ConfiguredConnectorInstance.ConnectedState);
                result = Result(id, ConfiguredSource, action, true, instance.State, "started",
                    $"Connector '{instance.InstanceId}' was started.", instance.InstanceId, previous);
                break;
            }
            default:
            {
                if (instance.State == ConfiguredConnectorInstance.StoppedState)
                {
                    result = Result(id, ConfiguredSource, action, true, instance.State, "already-stopped",
                        $"Connector '{instance.InstanceId}' is already stopped.", instance.InstanceId, previous);
                    break;
                }

                instance.ChangeState(ConfiguredConnectorInstance.StoppedState);
                result = Result(id, ConfiguredSource, action, true, instance.State, "stopped",
                    $"Connector '{instance.InstanceId}' was stopped.", instance.InstanceId, previous);
                break;
            }
        }

        await _configured.UpdateAsync(instance, ct);
        return result;
    }

    private async Task<ConnectorActionResultDto> RunHttpApiAsync(Guid id, string action, CancellationToken ct)
    {
        var instance = await _httpInstances.GetByIdForTenantAsync(id, TenantId, ct)
            ?? throw new KeyNotFoundException("HTTP API connector instance was not found.");

        var previous = instance.Status.ToString();
        var name = instance.Name;

        try
        {
            switch (action)
            {
                case "test":
                {
                    var test = await _mediator.Send(new TestHttpApiConnectorCommand(id), ct);
                    var current = await _httpInstances.GetByIdForTenantAsync(id, TenantId, ct);
                    var detail = test.Succeeded
                        ? $"The destination responded with HTTP {test.StatusCode}."
                        : test.Message ?? $"The destination responded with HTTP {test.StatusCode}.";
                    return Result(id, HttpApiSource, action, test.Succeeded, current?.Status.ToString() ?? previous,
                        test.Succeeded ? "test-succeeded" : "test-failed", detail, name, previous, audit: false);
                }
                case "start":
                    if (instance.Status == HttpApiConnectorStatus.Active)
                    {
                        return Result(id, HttpApiSource, action, true, previous, "already-started",
                            $"Connector '{name}' is already started.", name, previous);
                    }

                    if (instance.Status == HttpApiConnectorStatus.Disabled)
                    {
                        return Result(id, HttpApiSource, action, false, previous, "approval-required",
                            $"Connector '{name}' is disabled. It must be approved again before it can start.", name, previous);
                    }

                    await _mediator.Send(new ActivateHttpApiConnectorCommand(id), ct);
                    return Result(id, HttpApiSource, action, true, nameof(HttpApiConnectorStatus.Active), "started",
                        $"Connector '{name}' was started.", name, previous, audit: false);

                default:
                    if (instance.Status == HttpApiConnectorStatus.Disabled)
                    {
                        return Result(id, HttpApiSource, action, true, previous, "already-stopped",
                            $"Connector '{name}' is already stopped.", name, previous);
                    }

                    await _mediator.Send(new DeactivateHttpApiConnectorCommand(id), ct);
                    return Result(id, HttpApiSource, action, true, nameof(HttpApiConnectorStatus.Disabled), "stopped",
                        $"Connector '{name}' was stopped.", name, previous, audit: false);
            }
        }
        catch (InvalidOperationException ex)
        {
            var current = await _httpInstances.GetByIdForTenantAsync(id, TenantId, ct);
            return Result(id, HttpApiSource, action, false, current?.Status.ToString() ?? previous, "lifecycle-rejected",
                ex.Message, name, previous);
        }
    }

    private async Task<ConnectorActionResultDto> RunCatalogAsync(Guid id, string action, CancellationToken ct)
    {
        var connector = await _catalog.GetByIdAsync(id, ct)
            ?? throw new KeyNotFoundException("API connector was not found.");

        var state = await _catalogLifecycle.GetStateAsync(id, ct) ?? "Imported";
        var previous = state;
        var content = connector.Definition.Content ?? string.Empty;
        var valid = content.Contains("openapi", StringComparison.OrdinalIgnoreCase)
            || content.Contains("swagger", StringComparison.OrdinalIgnoreCase);
        var name = connector.Label;

        ConnectorActionResultDto result;
        switch (action)
        {
            case "test":
                // Imported OpenAPI definitions are passive and never cause outbound traffic.
                result = Result(id, CatalogSource, action, valid, state,
                    valid ? "test-configuration-valid" : "test-failed",
                    valid
                        ? $"The imported OpenAPI definition is valid and lists {connector.OperationCount} operations. Imported definitions are not called over the network."
                        : "The imported definition does not contain an OpenAPI or Swagger declaration.",
                    name, previous);
                if (!valid)
                {
                    state = ConfiguredConnectorInstance.FaultedState;
                    await _catalogLifecycle.SetStateAsync(id, state, ct);
                    result = result with { State = state };
                }
                break;

            case "start":
                if (state == "Enabled")
                {
                    result = Result(id, CatalogSource, action, true, state, "already-started",
                        $"Definition '{name}' is already enabled.", name, previous);
                    break;
                }

                if (!valid)
                {
                    result = Result(id, CatalogSource, action, false, state, "configuration-invalid",
                        "The imported definition must be valid before it can be enabled.", name, previous);
                    break;
                }

                state = "Enabled";
                await _catalogLifecycle.SetStateAsync(id, state, ct);
                result = Result(id, CatalogSource, action, true, state, "started",
                    $"Definition '{name}' was enabled. Imported definitions are not called over the network.", name, previous);
                break;

            default:
                if (state == ConfiguredConnectorInstance.StoppedState)
                {
                    result = Result(id, CatalogSource, action, true, state, "already-stopped",
                        $"Definition '{name}' is already stopped.", name, previous);
                    break;
                }

                state = ConfiguredConnectorInstance.StoppedState;
                await _catalogLifecycle.SetStateAsync(id, state, ct);
                result = Result(id, CatalogSource, action, true, state, "stopped",
                    $"Definition '{name}' was stopped.", name, previous);
                break;
        }

        return result;
    }

    private readonly Dictionary<ConnectorActionResultDto, (string Name, string Previous, bool Audit)> _auditInfo =
        new(ReferenceEqualityComparer.Instance);

    private ConnectorActionResultDto Result(
        Guid id,
        string source,
        string action,
        bool succeeded,
        string state,
        string code,
        string message,
        string name,
        string previous,
        bool audit = true)
    {
        var dto = new ConnectorActionResultDto(id, source, action, succeeded, state, code, message);
        _auditInfo[dto] = (name, previous, audit);
        return dto;
    }

    private async Task AuditAsync(ConnectorActionResultDto result, CancellationToken ct)
    {
        if (!_auditInfo.TryGetValue(result, out var info) || !info.Audit)
        {
            return;
        }

        var actionName = result.Action switch
        {
            "test" => "ConnectorTested",
            "start" => "ConnectorStarted",
            _ => "ConnectorStopped"
        };

        try
        {
            await _audit.WriteAsync(new AuditEvent(
                Action: actionName,
                Actor: Actor,
                Details: $"{result.Action} on {result.Source} connector '{info.Name}': state {info.Previous} -> {result.State}. {result.Message}",
                Target: result.Id.ToString("D"),
                Result: result.Succeeded ? "Success" : "Failure",
                OldValue: info.Previous,
                NewValue: result.State), ct);
            await _unitOfWork.SaveChangesAsync(ct);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Audit write failed for {Action} on connector {Id}", actionName, result.Id);
        }
    }
}

internal static class ConnectorEndpoint
{
    private static readonly string[] UrlKeys =
    [
        "baseUrl", "baseURL", "endpoint", "endpointUrl", "url", "wsdl", "serviceUrl", "address"
    ];

    public static Uri? Resolve(string type, string parameters, string format)
    {
        if (string.IsNullOrWhiteSpace(parameters))
        {
            return null;
        }

        var trimmed = parameters.TrimStart();
        string? candidate = null;

        if (trimmed.StartsWith('{'))
        {
            candidate = FromJson(parameters);
        }
        else if (trimmed.StartsWith('<'))
        {
            candidate = FromXml(parameters);
        }
        else
        {
            candidate = FromYaml(parameters);
        }

        if (candidate is null || !Uri.TryCreate(candidate.Trim(), UriKind.Absolute, out var uri))
        {
            return null;
        }

        if (string.Equals(type, "rest", StringComparison.OrdinalIgnoreCase) && trimmed.StartsWith('{'))
        {
            var healthPath = JsonString(parameters, "healthPath");
            if (!string.IsNullOrWhiteSpace(healthPath) && JsonString(parameters, "baseUrl") is not null)
            {
                var baseUri = uri.AbsoluteUri.EndsWith('/') ? uri : new Uri(uri.AbsoluteUri + "/");
                if (Uri.TryCreate(baseUri, healthPath.TrimStart('/'), out var combined))
                {
                    return combined;
                }
            }
        }

        return uri;
    }

    private static string? FromJson(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                return null;
            }

            foreach (var key in UrlKeys)
            {
                foreach (var property in root.EnumerateObject())
                {
                    if (string.Equals(property.Name, key, StringComparison.OrdinalIgnoreCase)
                        && property.Value.ValueKind == JsonValueKind.String
                        && !string.IsNullOrWhiteSpace(property.Value.GetString()))
                    {
                        return property.Value.GetString();
                    }
                }
            }

            if (root.TryGetProperty("servers", out var servers)
                && servers.ValueKind == JsonValueKind.Array)
            {
                foreach (var server in servers.EnumerateArray())
                {
                    if (server.ValueKind == JsonValueKind.Object
                        && server.TryGetProperty("url", out var url)
                        && url.ValueKind == JsonValueKind.String
                        && Uri.TryCreate(url.GetString(), UriKind.Absolute, out _))
                    {
                        return url.GetString();
                    }
                }
            }
        }
        catch (JsonException)
        {
            return null;
        }

        return null;
    }

    private static string? JsonString(string json, string name)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind == JsonValueKind.Object)
            {
                foreach (var property in doc.RootElement.EnumerateObject())
                {
                    if (string.Equals(property.Name, name, StringComparison.OrdinalIgnoreCase)
                        && property.Value.ValueKind == JsonValueKind.String)
                    {
                        return property.Value.GetString();
                    }
                }
            }
        }
        catch (JsonException)
        {
        }

        return null;
    }

    private static string? FromXml(string xml)
    {
        try
        {
            var settings = new XmlReaderSettings
            {
                DtdProcessing = DtdProcessing.Prohibit,
                XmlResolver = null,
                MaxCharactersFromEntities = 0
            };
            using var reader = XmlReader.Create(new StringReader(xml), settings);
            var doc = XDocument.Load(reader);

            var address = doc.Descendants()
                .Where(e => e.Name.LocalName == "address")
                .Select(e => e.Attribute("location")?.Value)
                .FirstOrDefault(v => !string.IsNullOrWhiteSpace(v));
            if (address is not null)
            {
                return address;
            }

            foreach (var key in UrlKeys)
            {
                var value = doc.Descendants()
                    .FirstOrDefault(e => string.Equals(e.Name.LocalName, key, StringComparison.OrdinalIgnoreCase))
                    ?.Value;
                if (!string.IsNullOrWhiteSpace(value) && Uri.TryCreate(value.Trim(), UriKind.Absolute, out _))
                {
                    return value;
                }
            }
        }
        catch (XmlException)
        {
        }

        return null;
    }

    private static string? FromYaml(string yaml)
    {
        foreach (var key in UrlKeys)
        {
            var match = Regex.Match(
                yaml,
                $@"(?im)^\s*{Regex.Escape(key)}\s*:\s*['""]?(?<url>https?://[^\s'""]+)");
            if (match.Success)
            {
                return match.Groups["url"].Value;
            }
        }

        var server = Regex.Match(yaml, @"(?im)^\s*-\s*url\s*:\s*['""]?(?<url>https?://[^\s'""]+)");
        return server.Success ? server.Groups["url"].Value : null;
    }
}
