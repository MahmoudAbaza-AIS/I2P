using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Infrastructure.Persistence;

/// <summary>
/// Seeds the first administrator user on startup (I2P-175), plus Development-only test users.
/// Must run after <see cref="RoleSeed.EnsureSystemRolesAsync"/>.
/// All seed paths are idempotent: existing usernames are left unchanged.
/// </summary>
public static class UserSeed
{
    private static readonly PasswordHasher<string> Hasher = new();

    /// <summary>Shared local-only password for Development seeded accounts. Never use in production.</summary>
    public const string DevelopmentPassword = "ChangeMe!DevOnly";

    public static class DevelopmentUserNames
    {
        public const string Admin = "admin";
        public const string Executive = "executive";
        public const string Manager = "manager";
        public const string Operator = "operator";
        public const string Viewer = "viewer";
        public const string Inactive = "inactive";
    }

    public static async Task EnsureFirstAdminAsync(
        I2PDbContext db,
        IConfiguration configuration,
        IHostEnvironment environment,
        ILogger logger,
        CancellationToken cancellationToken = default)
    {
        var username = Environment.GetEnvironmentVariable("Platform__FirstAdmin__Username")
            ?? configuration["Auth:FirstAdmin:Username"]
            ?? DevelopmentUserNames.Admin;

        var password = Environment.GetEnvironmentVariable("Platform__FirstAdmin__Password");

        if (string.IsNullOrWhiteSpace(password))
        {
            if (!environment.IsDevelopment())
            {
                throw new InvalidOperationException(
                    "Platform__FirstAdmin__Password environment variable is required outside Development. " +
                    "Set it before starting the platform.");
            }

            password = DevelopmentPassword;
            logger.LogWarning(
                "Using default development password for first admin user '{Username}'. " +
                "NEVER use this in production — set Platform__FirstAdmin__Password.",
                username);
        }

        await EnsureUserAsync(
            db,
            configuration,
            username,
            password,
            displayName: "Platform Administrator",
            isDisabled: false,
            isSystem: true,
            roleNames: [RoleSeed.RoleNames.Administrator, RoleSeed.RoleNames.IntegrationAdmin],
            logger,
            cancellationToken);
    }

    /// <summary>
    /// Seeds fictional Development-only users covering common roles and an inactive account.
    /// No-op outside Development. Safe to rerun — skips usernames that already exist.
    /// </summary>
    public static async Task EnsureDevelopmentUsersAsync(
        I2PDbContext db,
        IConfiguration configuration,
        IHostEnvironment environment,
        ILogger logger,
        CancellationToken cancellationToken = default)
    {
        if (!environment.IsDevelopment())
        {
            return;
        }

        await EnsureUserAsync(
            db,
            configuration,
            DevelopmentUserNames.Executive,
            DevelopmentPassword,
            displayName: "Executive",
            isDisabled: false,
            isSystem: false,
            roleNames: [RoleSeed.RoleNames.Executive],
            logger,
            cancellationToken);

        await EnsureUserAsync(
            db,
            configuration,
            DevelopmentUserNames.Manager,
            DevelopmentPassword,
            displayName: "Manager",
            isDisabled: false,
            isSystem: false,
            roleNames: [RoleSeed.RoleNames.Manager],
            logger,
            cancellationToken);

        await EnsureUserAsync(
            db,
            configuration,
            DevelopmentUserNames.Operator,
            DevelopmentPassword,
            displayName: "Dev Operator",
            isDisabled: false,
            isSystem: false,
            roleNames: [RoleSeed.RoleNames.Operator, RoleSeed.RoleNames.IntegrationOperator],
            logger,
            cancellationToken);

        await EnsureUserAsync(
            db,
            configuration,
            DevelopmentUserNames.Viewer,
            DevelopmentPassword,
            displayName: "Dev Viewer",
            isDisabled: false,
            isSystem: false,
            roleNames: [RoleSeed.RoleNames.Viewer, RoleSeed.RoleNames.IntegrationReader],
            logger,
            cancellationToken);

        await EnsureUserAsync(
            db,
            configuration,
            DevelopmentUserNames.Inactive,
            DevelopmentPassword,
            displayName: "Dev Inactive User",
            isDisabled: true,
            isSystem: false,
            roleNames: [RoleSeed.RoleNames.Viewer],
            logger,
            cancellationToken);

        // Role accounts share the administrator's tenant so they see the same connectors.
        var adminUsername = Environment.GetEnvironmentVariable("Platform__FirstAdmin__Username")
            ?? configuration["Auth:FirstAdmin:Username"]
            ?? DevelopmentUserNames.Admin;
        var adminTenant = await db.Users
            .Where(u => u.UserName == adminUsername)
            .Select(u => u.TenantId)
            .FirstOrDefaultAsync(cancellationToken);

        if (!string.IsNullOrWhiteSpace(adminTenant))
        {
            foreach (var username in new[] { DevelopmentUserNames.Executive, DevelopmentUserNames.Manager })
            {
                var existing = await db.Users.FirstOrDefaultAsync(u => u.UserName == username, cancellationToken);
                if (existing is not null && existing.TenantId != adminTenant)
                {
                    existing.TenantId = adminTenant;
                }
            }

            await db.SaveChangesAsync(cancellationToken);
        }
    }

    internal static string ResolveSeedTenantId(IConfiguration configuration)
    {
        var tenantId = configuration["Auth:DevTenantId"];
        if (string.IsNullOrWhiteSpace(tenantId))
        {
            tenantId = configuration["Auth:DefaultTenantId"];
        }

        if (string.IsNullOrWhiteSpace(tenantId))
        {
            throw new InvalidOperationException(
                "Auth:DevTenantId or Auth:DefaultTenantId is required to seed users with a tenant scope.");
        }

        return tenantId.Trim();
    }

    private static async Task EnsureUserAsync(
        I2PDbContext db,
        IConfiguration configuration,
        string username,
        string password,
        string displayName,
        bool isDisabled,
        bool isSystem,
        string[] roleNames,
        ILogger logger,
        CancellationToken cancellationToken)
    {
        var existing = await db.Users
            .FirstOrDefaultAsync(u => u.UserName == username, cancellationToken);

        if (existing is not null)
        {
            return;
        }

        var tenantId = ResolveSeedTenantId(configuration);

        var user = new PlatformUser
        {
            Id = Guid.NewGuid(),
            UserName = username,
            PasswordHash = Hasher.HashPassword(username, password),
            DisplayName = displayName,
            TenantId = tenantId,
            IsDisabled = isDisabled,
            IsSystem = isSystem,
            CreatedAtUtc = DateTimeOffset.UtcNow,
        };

        db.Users.Add(user);

        foreach (var roleName in roleNames)
        {
            var role = await db.Roles.FirstOrDefaultAsync(r => r.Name == roleName, cancellationToken);
            if (role is not null)
            {
                db.UserRoles.Add(new UserRole { UserId = user.Id, RoleId = role.Id });
            }
        }

        await db.SaveChangesAsync(cancellationToken);

        logger.LogInformation(
            "Seeded development user '{Username}' (id={UserId}, disabled={IsDisabled})",
            username,
            user.Id,
            isDisabled);
    }
}
