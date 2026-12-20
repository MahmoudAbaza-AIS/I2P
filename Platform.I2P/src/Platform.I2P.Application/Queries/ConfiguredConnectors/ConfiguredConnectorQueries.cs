using MediatR;
using Platform.I2P.Application.Connectors;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Application.Queries.ConfiguredConnectors;

public sealed record ListConnectorTypesQuery : IRequest<IReadOnlyList<ConnectorTypeDto>>;

public sealed class ListConnectorTypesHandler
    : IRequestHandler<ListConnectorTypesQuery, IReadOnlyList<ConnectorTypeDto>>
{
    public Task<IReadOnlyList<ConnectorTypeDto>> Handle(
        ListConnectorTypesQuery request,
        CancellationToken cancellationToken) =>
        Task.FromResult(ConnectorCatalog.Types);
}

public sealed record ListConfiguredConnectorsQuery : IRequest<IReadOnlyList<ConfiguredConnectorListItemDto>>;

public sealed class ListConfiguredConnectorsHandler
    : IRequestHandler<ListConfiguredConnectorsQuery, IReadOnlyList<ConfiguredConnectorListItemDto>>
{
    private readonly IConfiguredConnectorRepository _repository;
    private readonly ICurrentUserContext _user;

    public ListConfiguredConnectorsHandler(
        IConfiguredConnectorRepository repository,
        ICurrentUserContext user)
    {
        _repository = repository;
        _user = user;
    }

    public async Task<IReadOnlyList<ConfiguredConnectorListItemDto>> Handle(
        ListConfiguredConnectorsQuery request,
        CancellationToken cancellationToken)
    {
        var tenantId = string.IsNullOrWhiteSpace(_user.TenantId) ? "default" : _user.TenantId;
        var items = await _repository.ListForTenantAsync(tenantId, cancellationToken);
        return items.Select(ToListItem).ToList();
    }

    internal static ConfiguredConnectorListItemDto ToListItem(ConfiguredConnectorInstance instance)
    {
        var type = ConnectorCatalog.Find(instance.Type);
        return new ConfiguredConnectorListItemDto(
            instance.Id,
            instance.InstanceId,
            instance.Label,
            instance.Type,
            type?.DisplayName ?? instance.Type,
            instance.State,
            type is null ? "Framework/Demo" : ConnectorCatalog.DriverLabel(type),
            type?.ReadSupported ?? true,
            type?.WriteSupported ?? false,
            instance.CreatedAtUtc);
    }
}

public sealed record GetConfiguredConnectorQuery(Guid Id) : IRequest<ConfiguredConnectorDetailDto>;

public sealed class GetConfiguredConnectorHandler
    : IRequestHandler<GetConfiguredConnectorQuery, ConfiguredConnectorDetailDto>
{
    private readonly IConfiguredConnectorRepository _repository;
    private readonly ICurrentUserContext _user;

    public GetConfiguredConnectorHandler(
        IConfiguredConnectorRepository repository,
        ICurrentUserContext user)
    {
        _repository = repository;
        _user = user;
    }

    public async Task<ConfiguredConnectorDetailDto> Handle(
        GetConfiguredConnectorQuery request,
        CancellationToken cancellationToken)
    {
        var tenantId = string.IsNullOrWhiteSpace(_user.TenantId) ? "default" : _user.TenantId;
        var instance = await _repository.GetByIdForTenantAsync(request.Id, tenantId, cancellationToken)
            ?? throw new KeyNotFoundException("Connector instance was not found.");

        var type = ConnectorCatalog.Find(instance.Type);
        return new ConfiguredConnectorDetailDto(
            instance.Id,
            instance.InstanceId,
            instance.Label,
            instance.Type,
            type?.DisplayName ?? instance.Type,
            instance.State,
            ConnectorParameterRedaction.Redact(instance.Parameters, instance.ParametersFormat),
            instance.ParametersFormat,
            instance.CreatedAtUtc,
            instance.CreatedBy);
    }
}
