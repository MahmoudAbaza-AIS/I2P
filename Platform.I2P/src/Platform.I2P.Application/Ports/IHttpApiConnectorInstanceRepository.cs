using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Application.Ports;

public interface IHttpApiConnectorInstanceRepository
{
    Task AddAsync(HttpApiConnectorInstance instance, CancellationToken cancellationToken = default);
    Task UpdateAsync(HttpApiConnectorInstance instance, CancellationToken cancellationToken = default);
    Task<HttpApiConnectorInstance?> GetByIdForTenantAsync(
        Guid id,
        string tenantId,
        CancellationToken cancellationToken = default);
    Task<(IReadOnlyList<HttpApiConnectorInstance> Items, int TotalCount)> GetPagedForTenantAsync(
        string tenantId,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<HttpApiConnectorInstance>> ListForTenantAsync(
        string tenantId,
        CancellationToken cancellationToken = default);
}
