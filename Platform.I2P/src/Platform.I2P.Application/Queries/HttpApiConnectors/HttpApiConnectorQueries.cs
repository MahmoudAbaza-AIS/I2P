using FluentValidation;
using MediatR;
using Platform.I2P.Application.HttpApiConnectors;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;

namespace Platform.I2P.Application.Queries.HttpApiConnectors;

public sealed record ListHttpApiConnectorsQuery(int Page = 1, int PageSize = 50)
    : IRequest<PagedResultDto<HttpApiConnectorListItemDto>>;

public sealed class ListHttpApiConnectorsValidator : AbstractValidator<ListHttpApiConnectorsQuery>
{
    public ListHttpApiConnectorsValidator()
    {
        RuleFor(x => x.Page).GreaterThan(0);
        RuleFor(x => x.PageSize).InclusiveBetween(1, 500);
    }
}

public sealed class ListHttpApiConnectorsHandler
    : IRequestHandler<ListHttpApiConnectorsQuery, PagedResultDto<HttpApiConnectorListItemDto>>
{
    private readonly IHttpApiConnectorInstanceRepository _repository;
    private readonly ICurrentUserContext _user;

    public ListHttpApiConnectorsHandler(
        IHttpApiConnectorInstanceRepository repository,
        ICurrentUserContext user)
    {
        _repository = repository;
        _user = user;
    }

    public async Task<PagedResultDto<HttpApiConnectorListItemDto>> Handle(
        ListHttpApiConnectorsQuery request,
        CancellationToken cancellationToken)
    {
        var (items, total) = await _repository.GetPagedForTenantAsync(
            _user.TenantId,
            request.Page,
            request.PageSize,
            cancellationToken);

        return new PagedResultDto<HttpApiConnectorListItemDto>(
            items.Select(HttpApiConnectorMapping.ToListItem).ToList(),
            request.Page,
            request.PageSize,
            total);
    }
}

public sealed record GetHttpApiConnectorQuery(Guid Id) : IRequest<HttpApiConnectorDetailDto>;

public sealed class GetHttpApiConnectorValidator : AbstractValidator<GetHttpApiConnectorQuery>
{
    public GetHttpApiConnectorValidator() => RuleFor(x => x.Id).NotEmpty();
}

public sealed class GetHttpApiConnectorHandler
    : IRequestHandler<GetHttpApiConnectorQuery, HttpApiConnectorDetailDto>
{
    private readonly IHttpApiConnectorInstanceRepository _repository;
    private readonly ICurrentUserContext _user;

    public GetHttpApiConnectorHandler(
        IHttpApiConnectorInstanceRepository repository,
        ICurrentUserContext user)
    {
        _repository = repository;
        _user = user;
    }

    public async Task<HttpApiConnectorDetailDto> Handle(
        GetHttpApiConnectorQuery request,
        CancellationToken cancellationToken)
    {
        var instance = await _repository.GetByIdForTenantAsync(request.Id, _user.TenantId, cancellationToken)
            ?? throw new KeyNotFoundException($"HTTP API connector instance '{request.Id}' was not found.");
        return HttpApiConnectorMapping.ToDetail(instance);
    }
}

public sealed record GetHttpApiConnectorMappingPreviewQuery(Guid Id)
    : IRequest<HttpApiConnectorMappingPreviewDto>;

public sealed class GetHttpApiConnectorMappingPreviewHandler
    : IRequestHandler<GetHttpApiConnectorMappingPreviewQuery, HttpApiConnectorMappingPreviewDto>
{
    private readonly IHttpApiConnectorInstanceRepository _repository;
    private readonly ICurrentUserContext _user;

    public GetHttpApiConnectorMappingPreviewHandler(
        IHttpApiConnectorInstanceRepository repository,
        ICurrentUserContext user)
    {
        _repository = repository;
        _user = user;
    }

    public async Task<HttpApiConnectorMappingPreviewDto> Handle(
        GetHttpApiConnectorMappingPreviewQuery request,
        CancellationToken cancellationToken)
    {
        var instance = await _repository.GetByIdForTenantAsync(request.Id, _user.TenantId, cancellationToken)
            ?? throw new KeyNotFoundException($"HTTP API connector instance '{request.Id}' was not found.");

        return new HttpApiConnectorMappingPreviewDto(
            instance.Id,
            instance.LastTestedAtUtc,
            instance.LastTestStatusCode,
            instance.LastTestContentType,
            instance.LastTestMappingOutline,
            instance.LastTestSucceeded);
    }
}
