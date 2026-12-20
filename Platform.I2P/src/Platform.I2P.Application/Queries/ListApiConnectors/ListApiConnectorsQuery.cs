using FluentValidation;
using MediatR;
using Platform.I2P.Application.Ports;
using Platform.I2P.Contracts.Dtos;

namespace Platform.I2P.Application.Queries.ListApiConnectors;

public sealed record ListApiConnectorsQuery(int Page = 1, int PageSize = 50)
    : IRequest<PagedResultDto<ApiConnectorListItemDto>>;

public sealed class ListApiConnectorsValidator : AbstractValidator<ListApiConnectorsQuery>
{
    public ListApiConnectorsValidator()
    {
        RuleFor(x => x.Page).GreaterThan(0);
        RuleFor(x => x.PageSize).InclusiveBetween(1, 500);
    }
}

public sealed class ListApiConnectorsHandler
    : IRequestHandler<ListApiConnectorsQuery, PagedResultDto<ApiConnectorListItemDto>>
{
    private readonly IApiConnectorRepository _repository;
    private readonly IApiConnectorLifecycleRepository _lifecycle;

    public ListApiConnectorsHandler(
        IApiConnectorRepository repository,
        IApiConnectorLifecycleRepository lifecycle)
    {
        _repository = repository;
        _lifecycle = lifecycle;
    }

    public async Task<PagedResultDto<ApiConnectorListItemDto>> Handle(
        ListApiConnectorsQuery request,
        CancellationToken cancellationToken)
    {
        var (items, total) = await _repository.GetPagedAsync(
            request.Page,
            request.PageSize,
            cancellationToken);

        var states = await _lifecycle.GetStatesAsync(
            items.Select(c => c.Id).ToArray(),
            cancellationToken);

        var dtos = items.Select(c => new ApiConnectorListItemDto(
            c.Id,
            c.Label,
            c.Definition.OpenApiVersion,
            c.OperationCount,
            c.CreatedAtUtc,
            states.TryGetValue(c.Id, out var state) ? state : "Imported")).ToList();

        return new PagedResultDto<ApiConnectorListItemDto>(dtos, request.Page, request.PageSize, total);
    }
}
