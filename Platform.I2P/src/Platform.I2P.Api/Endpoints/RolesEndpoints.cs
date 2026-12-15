using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Endpoints;

public static class RolesEndpoints
{
    public static RouteGroupBuilder MapRolesEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/platform/roles")
            .RequireAuthorization(I2PAuthPolicies.RolesManage);

        group.MapGet(string.Empty, ListAsync);
        group.MapGet("/{id:guid}", GetByIdAsync);
        group.MapPost(string.Empty, CreateAsync);
        group.MapPut("/{id:guid}", UpdateAsync);
        group.MapPost("/{id:guid}/disable", DisableAsync);
        group.MapPost("/{id:guid}/enable", EnableAsync);
        group.MapPut("/{id:guid}/permissions", SetPermissionsAsync);
        group.MapDelete("/{id:guid}", DeleteAsync);

        return api;
    }

    private static async Task<IResult> ListAsync(I2PDbContext db, CancellationToken cancellationToken)
    {
        var roles = await db.Roles
            .AsNoTracking()
            .OrderBy(r => r.Name)
            .Select(r => RoleDto.FromEntity(r))
            .ToListAsync(cancellationToken);

        return Results.Ok(roles);
    }

    private static async Task<IResult> GetByIdAsync(Guid id, I2PDbContext db, CancellationToken cancellationToken)
    {
        var role = await db.Roles.AsNoTracking()
            .Include(r => r.RolePermissions)
            .ThenInclude(rp => rp.Permission)
            .FirstOrDefaultAsync(r => r.Id == id, cancellationToken);

        return role is null ? Results.NotFound() : Results.Ok(RoleDetailDto.FromEntity(role));
    }

    private static async Task<IResult> CreateAsync(
        CreateRoleRequest request,
        ClaimsPrincipal user,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Name))
        {
            return Results.Problem(
                detail: "Role name is required.",
                statusCode: StatusCodes.Status400BadRequest,
                title: "Validation failed");
        }

        var exists = await db.Roles.AnyAsync(
            r => r.Name == request.Name.Trim(), cancellationToken);

        if (exists)
        {
            return Results.Problem(
                detail: $"A role named '{request.Name.Trim()}' already exists.",
                statusCode: StatusCodes.Status409Conflict,
                title: "Conflict");
        }

        var role = new PlatformRole
        {
            Id = Guid.NewGuid(),
            Name = request.Name.Trim(),
            Description = request.Description?.Trim(),
            IsSystem = false,
            IsDisabled = false,
            CreatedAtUtc = DateTimeOffset.UtcNow,
        };

        db.Roles.Add(role);

        var actor = user.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync("RoleCreated", actor, $"Role '{role.Name}' (id={role.Id}) created.", cancellationToken);

        await db.SaveChangesAsync(cancellationToken);

        return Results.Created($"/api/v1/platform/roles/{role.Id}", RoleDto.FromEntity(role));
    }

    private static async Task<IResult> UpdateAsync(
        Guid id,
        UpdateRoleRequest request,
        ClaimsPrincipal user,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var role = await db.Roles.FirstOrDefaultAsync(r => r.Id == id, cancellationToken);
        if (role is null)
        {
            return Results.NotFound();
        }

        if (role.IsSystem && request.Name is not null &&
            !string.Equals(role.Name, request.Name.Trim(), StringComparison.Ordinal))
        {
            return Results.Problem(
                detail: "System roles cannot be renamed.",
                statusCode: StatusCodes.Status400BadRequest,
                title: "Forbidden mutation");
        }

        if (request.Name is not null)
        {
            var trimmed = request.Name.Trim();
            var nameConflict = await db.Roles.AnyAsync(
                r => r.Name == trimmed && r.Id != id, cancellationToken);

            if (nameConflict)
            {
                return Results.Problem(
                    detail: $"A role named '{trimmed}' already exists.",
                    statusCode: StatusCodes.Status409Conflict,
                    title: "Conflict");
            }

            role.Name = trimmed;
        }

        if (request.Description is not null)
        {
            role.Description = request.Description.Trim();
        }

        role.UpdatedAtUtc = DateTimeOffset.UtcNow;

        var actor = user.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync("RoleUpdated", actor, $"Role '{role.Name}' (id={role.Id}) updated.", cancellationToken);

        await db.SaveChangesAsync(cancellationToken);
        return Results.Ok(RoleDto.FromEntity(role));
    }

    private static async Task<IResult> DisableAsync(
        Guid id,
        ClaimsPrincipal user,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var role = await db.Roles.FirstOrDefaultAsync(r => r.Id == id, cancellationToken);
        if (role is null)
        {
            return Results.NotFound();
        }

        if (role.IsSystem)
        {
            return Results.Problem(
                detail: "System roles cannot be disabled.",
                statusCode: StatusCodes.Status400BadRequest,
                title: "Forbidden mutation");
        }

        role.IsDisabled = true;
        role.UpdatedAtUtc = DateTimeOffset.UtcNow;

        var actor = user.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync("RoleDisabled", actor, $"Role '{role.Name}' (id={role.Id}) disabled.", cancellationToken);

        await db.SaveChangesAsync(cancellationToken);
        return Results.NoContent();
    }

    private static async Task<IResult> EnableAsync(
        Guid id,
        ClaimsPrincipal user,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var role = await db.Roles.FirstOrDefaultAsync(r => r.Id == id, cancellationToken);
        if (role is null)
        {
            return Results.NotFound();
        }

        role.IsDisabled = false;
        role.UpdatedAtUtc = DateTimeOffset.UtcNow;

        var actor = user.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync("RoleEnabled", actor, $"Role '{role.Name}' (id={role.Id}) enabled.", cancellationToken);

        await db.SaveChangesAsync(cancellationToken);
        return Results.NoContent();
    }

    private static async Task<IResult> SetPermissionsAsync(
        Guid id,
        SetRolePermissionsRequest request,
        ClaimsPrincipal user,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var role = await db.Roles
            .Include(r => r.RolePermissions)
            .ThenInclude(rp => rp.Permission)
            .FirstOrDefaultAsync(r => r.Id == id, cancellationToken);

        if (role is null)
        {
            return Results.NotFound();
        }

        if (role.IsSystem)
        {
            return Results.Problem(
                detail: "System role permissions are managed by seed and cannot be changed via API.",
                statusCode: StatusCodes.Status400BadRequest,
                title: "Forbidden mutation");
        }

        var permissionIds = (request.PermissionIds ?? []).Distinct().ToArray();
        var found = await db.Permissions
            .Where(p => permissionIds.Contains(p.Id))
            .Select(p => p.Id)
            .ToListAsync(cancellationToken);

        if (found.Count != permissionIds.Length)
        {
            return Results.Problem(
                detail: "One or more permission IDs were not found.",
                statusCode: StatusCodes.Status400BadRequest,
                title: "Validation failed");
        }

        db.RolePermissions.RemoveRange(role.RolePermissions);
        foreach (var permissionId in permissionIds)
        {
            db.RolePermissions.Add(new RolePermission
            {
                RoleId = role.Id,
                PermissionId = permissionId
            });
        }

        role.UpdatedAtUtc = DateTimeOffset.UtcNow;

        var actor = user.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync(
            "RolePermissionsSet",
            actor,
            $"Role '{role.Name}' permissions replaced ({permissionIds.Length} permissions).",
            cancellationToken);

        await db.SaveChangesAsync(cancellationToken);

        await db.Entry(role).Collection(r => r.RolePermissions).Query()
            .Include(rp => rp.Permission)
            .LoadAsync(cancellationToken);

        return Results.Ok(RoleDetailDto.FromEntity(role));
    }

    private static async Task<IResult> DeleteAsync(
        Guid id,
        ClaimsPrincipal user,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var role = await db.Roles.FirstOrDefaultAsync(r => r.Id == id, cancellationToken);
        if (role is null)
        {
            return Results.NotFound();
        }

        if (role.IsSystem)
        {
            return Results.Problem(
                detail: "System roles cannot be deleted.",
                statusCode: StatusCodes.Status400BadRequest,
                title: "Forbidden mutation");
        }

        db.Roles.Remove(role);

        var actor = user.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync("RoleDeleted", actor, $"Role '{role.Name}' (id={role.Id}) deleted.", cancellationToken);

        await db.SaveChangesAsync(cancellationToken);
        return Results.NoContent();
    }
}

public sealed record RoleDto(
    Guid Id,
    string Name,
    string? Description,
    bool IsSystem,
    bool IsDisabled,
    DateTimeOffset CreatedAtUtc,
    DateTimeOffset? UpdatedAtUtc)
{
    internal static RoleDto FromEntity(PlatformRole r) =>
        new(r.Id, r.Name, r.Description, r.IsSystem, r.IsDisabled, r.CreatedAtUtc, r.UpdatedAtUtc);
}

public sealed record RoleDetailDto(
    Guid Id,
    string Name,
    string? Description,
    bool IsSystem,
    bool IsDisabled,
    DateTimeOffset CreatedAtUtc,
    DateTimeOffset? UpdatedAtUtc,
    IReadOnlyList<PermissionDto> Permissions)
{
    internal static RoleDetailDto FromEntity(PlatformRole r) =>
        new(
            r.Id,
            r.Name,
            r.Description,
            r.IsSystem,
            r.IsDisabled,
            r.CreatedAtUtc,
            r.UpdatedAtUtc,
            r.RolePermissions
                .Where(rp => rp.Permission is not null)
                .Select(rp => new PermissionDto(rp.Permission!.Id, rp.Permission.Name, rp.Permission.Description))
                .OrderBy(p => p.Name)
                .ToList());
}

public sealed record PermissionDto(Guid Id, string Name, string? Description);

public sealed record CreateRoleRequest(string Name, string? Description);

public sealed record UpdateRoleRequest(string? Name, string? Description);

public sealed record SetRolePermissionsRequest(IReadOnlyList<Guid>? PermissionIds);
