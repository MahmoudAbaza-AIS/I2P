using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Application.Ports;

/// <summary>Persistence port for platform API connector catalog documents.</summary>
public interface IApiConnectorRepository
{
    Task InsertAsync(ApiConnector connector, CancellationToken cancellationToken = default);

    Task<ApiConnector?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default);

    Task<(IReadOnlyList<ApiConnector> Items, int TotalCount)> GetPagedAsync(
        int page,
        int pageSize,
        CancellationToken cancellationToken = default);
}
