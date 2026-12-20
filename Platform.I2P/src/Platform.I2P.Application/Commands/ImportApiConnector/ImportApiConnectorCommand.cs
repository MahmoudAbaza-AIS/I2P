using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Domain.Exceptions;

namespace Platform.I2P.Application.Commands.ImportApiConnector;

public sealed record ImportApiConnectorCommand(
    string Label,
    string FileName,
    string Content)
    : IRequest<ImportApiConnectorResultDto>;

public sealed class ImportApiConnectorValidator : AbstractValidator<ImportApiConnectorCommand>
{
    public ImportApiConnectorValidator(IOptions<ApiConnectorOptions> options)
    {
        var maxBytes = Math.Max(1, options.Value.MaxUploadBytes);

        RuleFor(x => x.Label)
            .NotEmpty()
            .MaximumLength(200);

        RuleFor(x => x.FileName)
            .NotEmpty()
            .MaximumLength(260);

        RuleFor(x => x.Content)
            .NotEmpty()
            .Must(c => System.Text.Encoding.UTF8.GetByteCount(c) <= maxBytes)
            .WithMessage($"OpenAPI definition must be {maxBytes} bytes or fewer (UTF-8).");
    }
}

public sealed class ImportApiConnectorHandler
    : IRequestHandler<ImportApiConnectorCommand, ImportApiConnectorResultDto>
{
    private readonly IOpenApiDefinitionParser _parser;
    private readonly IApiConnectorRepository _repository;
    private readonly IAuditWriter _audit;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserContext _user;
    private readonly ApiConnectorOptions _options;
    private readonly ILogger<ImportApiConnectorHandler> _logger;

    public ImportApiConnectorHandler(
        IOpenApiDefinitionParser parser,
        IApiConnectorRepository repository,
        IAuditWriter audit,
        IUnitOfWork unitOfWork,
        ICurrentUserContext user,
        IOptions<ApiConnectorOptions> options,
        ILogger<ImportApiConnectorHandler> logger)
    {
        _parser = parser;
        _repository = repository;
        _audit = audit;
        _unitOfWork = unitOfWork;
        _user = user;
        _options = options.Value;
        _logger = logger;
    }

    public async Task<ImportApiConnectorResultDto> Handle(
        ImportApiConnectorCommand request,
        CancellationToken cancellationToken)
    {
        var limits = new ApiConnectorParseLimits(
            _options.MaxUploadBytes,
            _options.MaxOperations,
            _options.MaxParserDepth);

        ParsedOpenApiDefinition parsed;
        try
        {
            parsed = _parser.Parse(request.FileName, request.Content, limits);
        }
        catch (InvalidOpenApiDefinitionException)
        {
            throw;
        }
        catch (Exception ex)
        {
            throw new InvalidOpenApiDefinitionException(
                "The OpenAPI definition could not be parsed. Remove credentials and sensitive examples before uploading.",
                ex);
        }

        var actor = string.IsNullOrWhiteSpace(_user.Subject) ? "unknown" : _user.Subject;
        var connector = ApiConnector.Create(
            request.Label,
            parsed.Definition,
            parsed.Operations,
            actor);

        // MongoDB write first. SQL audit is a separate store — not atomic with Mongo.
        await _repository.InsertAsync(connector, cancellationToken);

        try
        {
            await _audit.WriteAsync(new AuditEvent(
                Action: "ApiConnectorImported",
                Actor: actor,
                Details: $"API connector '{connector.Label}' imported ({connector.OperationCount} operations, OpenAPI {connector.Definition.OpenApiVersion}).",
                Target: connector.Id.ToString("D"),
                Result: "Success"), cancellationToken);

            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }
        catch (Exception ex)
        {
            // Connector is already persisted in MongoDB. Do not claim "nothing was saved".
            _logger.LogError(
                ex,
                "API connector {ConnectorId} was persisted but platform audit write failed",
                connector.Id);
        }

        return new ImportApiConnectorResultDto(connector.Id);
    }
}
