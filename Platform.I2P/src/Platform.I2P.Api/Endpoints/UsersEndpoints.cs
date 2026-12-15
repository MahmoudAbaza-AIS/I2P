using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Endpoints;

public static class UsersEndpoints
{
    private static readonly PasswordHasher<string> Hasher = new();

    public static RouteGroupBuilder MapUsersEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/platform/users")
            .RequireAuthorization(I2PAuthPolicies.UsersManage);

        group.MapGet(string.Empty, ListAsync);
        group.MapPost(string.Empty, CreateAsync);
        group.MapPost("/{id:guid}/disable", DisableAsync);
        group.MapPut("/{id:guid}/roles", SetRolesAsync);

        return api;
    }

    private static async Task<IResult> ListAsync(I2PDbContext db, CancellationToken cancellationToken)
    {
        var users = await db.Users
            .AsNoTracking()
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .OrderBy(u => u.UserName)
            .Select(u => UserDto.FromEntity(u))
            .ToListAsync(cancellationToken);

        return Results.Ok(users);
    }

    private static async Task<IResult> CreateAsync(
        CreateUserRequest request,
        ClaimsPrincipal userPrincipal,
        ICurrentUserContext currentUser,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.UserName))
            return Results.Problem("Username is required.", statusCode: 400, title: "Validation failed");
        if (string.IsNullOrWhiteSpace(request.Password))
            return Results.Problem("Password is required.", statusCode: 400, title: "Validation failed");

        var exists = await db.Users.AnyAsync(u => u.UserName == request.UserName.Trim(), cancellationToken);
        if (exists)
            return Results.Problem($"User '{request.UserName.Trim()}' already exists.", statusCode: 409, title: "Conflict");

        var tenantId = string.IsNullOrWhiteSpace(request.TenantId)
            ? currentUser.TenantId
            : request.TenantId.Trim();

        var user = new PlatformUser
        {
            Id = Guid.NewGuid(),
            UserName = request.UserName.Trim(),
            PasswordHash = Hasher.HashPassword(request.UserName.Trim(), request.Password),
            DisplayName = request.DisplayName?.Trim(),
            TenantId = tenantId,
            IsDisabled = false,
            IsSystem = false,
            CreatedAtUtc = DateTimeOffset.UtcNow,
        };

        db.Users.Add(user);

        var actor = userPrincipal.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync(new AuditEvent(
            "UserCreated", actor,
            $"User '{user.UserName}' (id={user.Id}) created.",
            Target: user.UserName));

        await db.SaveChangesAsync(cancellationToken);

        return Results.Created("/api/v1/platform/users", UserDto.FromEntity(user));
    }

    private static async Task<IResult> DisableAsync(
        Guid id,
        ClaimsPrincipal userPrincipal,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
        if (user is null) return Results.NotFound();

        user.IsDisabled = true;
        user.UpdatedAtUtc = DateTimeOffset.UtcNow;

        var actor = userPrincipal.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync(new AuditEvent(
            "UserDisabled", actor,
            $"User '{user.UserName}' (id={user.Id}) disabled.",
            Target: user.UserName));

        await db.SaveChangesAsync(cancellationToken);
        return Results.NoContent();
    }

    private static async Task<IResult> SetRolesAsync(
        Guid id,
        SetUserRolesRequest request,
        ClaimsPrincipal userPrincipal,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var user = await db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
        if (user is null) return Results.NotFound();

        var roleIds = (request.RoleIds ?? []).Distinct().ToArray();
        var found = await db.Roles
            .Where(r => roleIds.Contains(r.Id))
            .Select(r => r.Id)
            .ToListAsync(cancellationToken);

        if (found.Count != roleIds.Length)
            return Results.Problem("One or more role IDs were not found.", statusCode: 400, title: "Validation failed");

        db.UserRoles.RemoveRange(user.UserRoles);
        foreach (var roleId in roleIds)
            db.UserRoles.Add(new UserRole { UserId = user.Id, RoleId = roleId });

        user.UpdatedAtUtc = DateTimeOffset.UtcNow;

        var actor = userPrincipal.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync(new AuditEvent(
            "UserRolesSet", actor,
            $"User '{user.UserName}' roles replaced ({roleIds.Length} roles).",
            Target: user.UserName));

        await db.SaveChangesAsync(cancellationToken);

        await db.Entry(user).Collection(u => u.UserRoles).Query()
            .Include(ur => ur.Role)
            .LoadAsync(cancellationToken);

        return Results.Ok(UserDto.FromEntity(user));
    }
}

public sealed record UserDto(
    Guid Id,
    string UserName,
    string? DisplayName,
    string TenantId,
    bool IsDisabled,
    bool IsSystem,
    DateTimeOffset CreatedAtUtc,
    DateTimeOffset? UpdatedAtUtc,
    IReadOnlyList<string> Roles)
{
    internal static UserDto FromEntity(PlatformUser u) =>
        new(u.Id, u.UserName, u.DisplayName, u.TenantId, u.IsDisabled, u.IsSystem,
            u.CreatedAtUtc, u.UpdatedAtUtc,
            u.UserRoles.Where(ur => ur.Role is not null)
                .Select(ur => ur.Role.Name).OrderBy(n => n).ToList());
}

public sealed record CreateUserRequest(string UserName, string Password, string? DisplayName, string? TenantId = null);
public sealed record SetUserRolesRequest(IReadOnlyList<Guid>? RoleIds);
