using Microsoft.EntityFrameworkCore;
using Platform.I2P.Application.Security;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Endpoints;

public static class AuditEndpoints
{
    public static RouteGroupBuilder MapAuditEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/platform/audit")
            .RequireAuthorization(I2PAuthPolicies.AuditRead);

        group.MapGet(string.Empty, ListAsync);

        return api;
    }

    private static async Task<IResult> ListAsync(
        I2PDbContext db,
        int page = 1,
        int pageSize = 50,
        CancellationToken cancellationToken = default)
    {
        if (page < 1) page = 1;
        if (pageSize < 1) pageSize = 1;
        if (pageSize > 200) pageSize = 200;

        var total = await db.AuditRecords.CountAsync(cancellationToken);

        var items = await db.AuditRecords
            .AsNoTracking()
            .OrderByDescending(a => a.CreatedAtUtc)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(a => new AuditRecordDto(
                a.Id,
                a.Action,
                a.Actor,
                a.Details,
                a.Target,
                a.Result,
                a.CorrelationId,
                a.OldValue,
                a.NewValue,
                a.CreatedAtUtc))
            .ToListAsync(cancellationToken);

        return Results.Ok(new AuditListResponse(items, total, page, pageSize));
    }
}

public sealed record AuditRecordDto(
    Guid Id,
    string Action,
    string Actor,
    string Details,
    string? Target,
    string Result,
    string? CorrelationId,
    string? OldValue,
    string? NewValue,
    DateTimeOffset CreatedAtUtc);

public sealed record AuditListResponse(
    IReadOnlyList<AuditRecordDto> Items,
    int TotalCount,
    int Page,
    int PageSize);
