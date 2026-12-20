using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Application.Ports;

public interface IConfiguredConnectorRepository
{
    Task InsertAsync(ConfiguredConnectorInstance instance, CancellationToken cancellationToken = default);

    Task UpdateAsync(ConfiguredConnectorInstance instance, CancellationToken cancellationToken = default);

    Task<ConfiguredConnectorInstance?> GetByIdForTenantAsync(
        Guid id,
        string tenantId,
        CancellationToken cancellationToken = default);

    Task<bool> InstanceIdExistsAsync(
        string tenantId,
        string instanceId,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<ConfiguredConnectorInstance>> ListForTenantAsync(
        string tenantId,
        CancellationToken cancellationToken = default);
}
