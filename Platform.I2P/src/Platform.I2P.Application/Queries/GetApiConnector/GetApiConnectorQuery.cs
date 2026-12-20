using FluentValidation;
using MediatR;
using Platform.I2P.Application.Ports;
using Platform.I2P.Contracts.Dtos;

namespace Platform.I2P.Application.Queries.GetApiConnector;

public sealed record GetApiConnectorQuery(Guid Id)
    : IRequest<ApiConnectorDetailDto>;

public sealed class GetApiConnectorValidator : AbstractValidator<GetApiConnectorQuery>
{
    public GetApiConnectorValidator()
    {
        RuleFor(x => x.Id).NotEmpty();
    }
}

public sealed class GetApiConnectorHandler
    : IRequestHandler<GetApiConnectorQuery, ApiConnectorDetailDto>
{
    private readonly IApiConnectorRepository _repository;

    public GetApiConnectorHandler(IApiConnectorRepository repository)
    {
        _repository = repository;
    }

    public async Task<ApiConnectorDetailDto> Handle(
        GetApiConnectorQuery request,
        CancellationToken cancellationToken)
    {
        var connector = await _repository.GetByIdAsync(request.Id, cancellationToken)
            ?? throw new KeyNotFoundException($"API connector '{request.Id}' was not found.");

        var operations = connector.Operations
            .Select(o => new ApiOperationDto(
                o.Method,
                o.Path,
                o.OperationId,
                o.Summary,
                o.QueryParameters.Select(p => new ApiQueryParameterDto(p.Name, p.Required)).ToList()))
            .ToList();

        return new ApiConnectorDetailDto(
            connector.Id,
            connector.Label,
            connector.Definition.FileName,
            connector.Definition.Format,
            connector.Definition.OpenApiVersion,
            connector.OperationCount,
            connector.CreatedAtUtc,
            connector.CreatedBy,
            operations);
    }
}
