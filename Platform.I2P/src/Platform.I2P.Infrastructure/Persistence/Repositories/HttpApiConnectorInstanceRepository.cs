using Microsoft.EntityFrameworkCore;
using Platform.I2P.Application.Ports;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Infrastructure.Persistence.Repositories;

public sealed class HttpApiConnectorInstanceRepository : IHttpApiConnectorInstanceRepository
{
    private readonly I2PDbContext _db;

    public HttpApiConnectorInstanceRepository(I2PDbContext db) => _db = db;

    public Task AddAsync(HttpApiConnectorInstance instance, CancellationToken cancellationToken = default)
    {
        _db.HttpApiConnectorInstances.Add(instance);
        return Task.CompletedTask;
    }

    public Task UpdateAsync(HttpApiConnectorInstance instance, CancellationToken cancellationToken = default)
    {
        _db.HttpApiConnectorInstances.Update(instance);
        return Task.CompletedTask;
    }

    public Task<HttpApiConnectorInstance?> GetByIdForTenantAsync(
        Guid id,
        string tenantId,
        CancellationToken cancellationToken = default) =>
        _db.HttpApiConnectorInstances.FirstOrDefaultAsync(
            x => x.Id == id && x.TenantId == tenantId,
            cancellationToken);

    public async Task<(IReadOnlyList<HttpApiConnectorInstance> Items, int TotalCount)> GetPagedForTenantAsync(
        string tenantId,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        var query = _db.HttpApiConnectorInstances.AsNoTracking()
            .Where(x => x.TenantId == tenantId);

        var total = await query.CountAsync(cancellationToken);
        var items = await query
            .OrderByDescending(x => x.CreatedAtUtc)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return (items, total);
    }

    public async Task<IReadOnlyList<HttpApiConnectorInstance>> ListForTenantAsync(
        string tenantId,
        CancellationToken cancellationToken = default)
    {
        return await _db.HttpApiConnectorInstances.AsNoTracking()
            .Where(x => x.TenantId == tenantId)
            .ToListAsync(cancellationToken);
    }
}
