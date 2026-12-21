using System.Text;
using System.Text.Json;
using System.Xml;
using System.Xml.Linq;
using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging;
using Platform.I2P.Application.Connectors;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Application.Commands.ConfiguredConnectors;

public sealed record CreateConfiguredConnectorCommand(CreateConfiguredConnectorRequest Request)
    : IRequest<ConfiguredConnectorIdDto>;

public sealed class CreateConfiguredConnectorValidator : AbstractValidator<CreateConfiguredConnectorCommand>
{
    public const int MaxParameterBytes = 1_048_576;

    public CreateConfiguredConnectorValidator()
    {
        RuleFor(x => x.Request).NotNull();

        RuleFor(x => x.Request.InstanceId)
            .NotEmpty().WithMessage("Instance ID is required.")
            .MaximumLength(100)
            .Matches("^[A-Za-z0-9][A-Za-z0-9._-]*$")
            .WithMessage("Instance ID may contain letters, digits, dots, underscores, and hyphens, and must start with a letter or digit.");

        RuleFor(x => x.Request.Label)
            .NotEmpty().WithMessage("Label is required.")
            .MaximumLength(200);

        RuleFor(x => x.Request.Type)
            .NotEmpty().WithMessage("Connector type is required.")
            .Must(type => ConnectorCatalog.Find(type)?.Configurable == true)
            .WithMessage("Only REST API and SOAP API connectors can be configured.");

        RuleFor(x => x.Request.Parameters)
            .NotEmpty().WithMessage("Parameters are required.")
            .Must(p => p is null || Encoding.UTF8.GetByteCount(p) <= MaxParameterBytes)
            .WithMessage("Parameters must be 1 MiB or fewer.");

        RuleFor(x => x.Request)
            .Must(r => r is null || ParameterDocument.IsValid(r.Type, r.Parameters, r.ParametersFormat, out _, requireSoapXml: true))
            .WithMessage(x =>
            {
                ParameterDocument.IsValid(x.Request?.Type, x.Request?.Parameters, x.Request?.ParametersFormat, out var error, requireSoapXml: true);
                return error;
            });
    }
}

public static class ParameterDocument
{
    public static string DetectFormat(string? type, string? content, string? requestedFormat)
    {
        var requested = requestedFormat?.Trim().ToLowerInvariant();
        if (requested is "json" or "yaml" or "xml")
        {
            return requested;
        }

        var trimmed = content?.TrimStart() ?? string.Empty;
        if (trimmed.StartsWith('<'))
        {
            return "xml";
        }

        if (trimmed.StartsWith('{') || trimmed.StartsWith('['))
        {
            return "json";
        }

        return string.Equals(type, "rest", StringComparison.OrdinalIgnoreCase) ? "yaml" : "json";
    }

    public static bool IsValid(
        string? type,
        string? content,
        string? requestedFormat,
        out string error,
        bool requireSoapXml = false)
    {
        error = string.Empty;
        if (string.IsNullOrWhiteSpace(content))
        {
            error = "Parameters are required.";
            return false;
        }

        var isSoap = string.Equals(type, "soap", StringComparison.OrdinalIgnoreCase);
        if (requireSoapXml && isSoap)
        {
            if (!content.TrimStart().StartsWith('<') || !IsWellFormedXml(content))
            {
                error = "SOAP parameters must be valid XML.";
                return false;
            }

            return true;
        }

        var format = DetectFormat(type, content, requestedFormat);
        if (format == "json")
        {
            try
            {
                using var doc = JsonDocument.Parse(content);
                if (doc.RootElement.ValueKind is not (JsonValueKind.Object or JsonValueKind.Array))
                {
                    error = "Parameters JSON must be an object or an array.";
                    return false;
                }

                return true;
            }
            catch (JsonException)
            {
                error = "Parameters must be valid JSON.";
                return false;
            }
        }

        if (format == "xml")
        {
            if (!string.Equals(type, "soap", StringComparison.OrdinalIgnoreCase))
            {
                error = "REST API parameters must be JSON or YAML.";
                return false;
            }

            if (IsWellFormedXml(content))
            {
                return true;
            }

            error = "SOAP parameters must be valid XML.";
            return false;
        }

        if (format == "yaml" && string.Equals(type, "rest", StringComparison.OrdinalIgnoreCase))
        {
            if (content.Contains("openapi", StringComparison.OrdinalIgnoreCase)
                || content.Contains("swagger", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }

            error = "YAML parameters must contain an OpenAPI definition.";
            return false;
        }

        error = "Parameters format is not supported for this connector type.";
        return false;
    }

    private static bool IsWellFormedXml(string content)
    {
        try
        {
            var settings = new XmlReaderSettings
            {
                DtdProcessing = DtdProcessing.Prohibit,
                XmlResolver = null,
                MaxCharactersFromEntities = 0
            };
            using var reader = XmlReader.Create(new StringReader(content), settings);
            XDocument.Load(reader);
            return true;
        }
        catch (XmlException)
        {
            return false;
        }
    }
}

public sealed class CreateConfiguredConnectorHandler
    : IRequestHandler<CreateConfiguredConnectorCommand, ConfiguredConnectorIdDto>
{
    private readonly IConfiguredConnectorRepository _repository;
    private readonly ICurrentUserContext _user;
    private readonly IAuditWriter _audit;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<CreateConfiguredConnectorHandler> _logger;

    public CreateConfiguredConnectorHandler(
        IConfiguredConnectorRepository repository,
        ICurrentUserContext user,
        IAuditWriter audit,
        IUnitOfWork unitOfWork,
        ILogger<CreateConfiguredConnectorHandler> logger)
    {
        _repository = repository;
        _user = user;
        _audit = audit;
        _unitOfWork = unitOfWork;
        _logger = logger;
    }

    public async Task<ConfiguredConnectorIdDto> Handle(
        CreateConfiguredConnectorCommand command,
        CancellationToken cancellationToken)
    {
        var request = command.Request;
        var tenantId = string.IsNullOrWhiteSpace(_user.TenantId) ? "default" : _user.TenantId;
        var instanceId = request.InstanceId.Trim();

        if (await _repository.InstanceIdExistsAsync(tenantId, instanceId, cancellationToken))
        {
            throw new InvalidOperationException($"Conflict: connector instance '{instanceId}' already exists.");
        }

        var type = ConnectorCatalog.Find(request.Type)
            ?? throw new InvalidOperationException("Unsupported connector type.");

        var actor = string.IsNullOrWhiteSpace(_user.Subject) ? "unknown" : _user.Subject;
        var format = string.Equals(type.Type, "soap", StringComparison.OrdinalIgnoreCase)
            ? "xml"
            : ParameterDocument.DetectFormat(type.Type, request.Parameters, request.ParametersFormat);
        var instance = ConfiguredConnectorInstance.Create(
            tenantId,
            instanceId,
            request.Label,
            type.Type,
            request.Parameters,
            format,
            actor);

        await _repository.InsertAsync(instance, cancellationToken);

        try
        {
            await _audit.WriteAsync(new AuditEvent(
                Action: "ConnectorConfigured",
                Actor: actor,
                Details: $"Connector '{instance.InstanceId}' ({type.DisplayName}) configured as '{instance.Label}'.",
                Target: instance.Id.ToString("D"),
                Result: "Success"), cancellationToken);
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Connector {ConnectorId} was saved but audit write failed", instance.Id);
        }

        return new ConfiguredConnectorIdDto(instance.Id, instance.InstanceId);
    }
}
