using Microsoft.EntityFrameworkCore;
using Platform.I2P.Application.Security;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Endpoints;

public static class PermissionsEndpoints
{
    public static RouteGroupBuilder MapPermissionsEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/platform/permissions")
            .RequireAuthorization(I2PAuthPolicies.PermissionsManage);

        group.MapGet(string.Empty, ListAsync);

        return api;
    }

    private static async Task<IResult> ListAsync(I2PDbContext db, CancellationToken cancellationToken)
    {
        var permissions = await db.Permissions
            .AsNoTracking()
            .OrderBy(p => p.Name)
            .Select(p => new PermissionListDto(p.Id, p.Name, p.Description))
            .ToListAsync(cancellationToken);

        return Results.Ok(permissions);
    }
}

public sealed record PermissionListDto(Guid Id, string Name, string? Description);
