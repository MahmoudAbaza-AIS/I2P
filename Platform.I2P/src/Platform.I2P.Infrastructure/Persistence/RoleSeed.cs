using Microsoft.EntityFrameworkCore;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Infrastructure.Persistence;

/// <summary>
/// Idempotent seed for system roles and permissions (I2P-163 / I2P-79 / I2P-164).
/// Safe to call on every startup — upserts by name without duplicating.
/// </summary>
public static class RoleSeed
{
    // ── Permission names ──────────────────────────────────────────────────────

    public static class PermissionNames
    {
        public const string HealthRead            = "Platform.Health.Read";
        public const string UsersRead             = "Platform.Users.Read";
        public const string UsersManage           = "Platform.Users.Manage";
        public const string RolesManage           = "Platform.Roles.Manage";
        public const string PermissionsManage     = "Platform.Permissions.Manage";
        public const string ModulesManage         = "Platform.Modules.Manage";
        public const string ConfigurationRead     = "Platform.Configuration.Read";
        public const string AuditRead             = "Platform.Audit.Read";
        public const string ConnectorsRead        = "Platform.Connectors.Read";
        public const string ConnectorsManage      = "Platform.Connectors.Manage";
        public const string ConnectorsApprove     = "Platform.Connectors.Approve";
        public const string IntegrationRead       = "Integration.Read";
        public const string IntegrationOperate    = "Integration.Operate";
        public const string IntegrationAdminister = "Integration.Administer";
    }

    // ── System role names ─────────────────────────────────────────────────────

    public static class RoleNames
    {
        // Integration roles (map to auth policies)
        public const string IntegrationReader   = "Integration.Reader";
        public const string IntegrationOperator = "Integration.Operator";
        public const string IntegrationAdmin    = "Integration.Admin";

        // Dashboard-facing roles
        public const string Administrator = "Administrator";
        public const string Executive     = "Executive";
        public const string Manager       = "Manager";
        public const string Operator      = "Operator";
        public const string Viewer        = "Viewer";
    }

    /// <summary>
    /// Upserts system roles and permissions.  Idempotent — runs in a single transaction.
    /// </summary>
    public static async Task EnsureSystemRolesAsync(I2PDbContext db, CancellationToken cancellationToken = default)
    {
        // ── 1. Upsert permissions ─────────────────────────────────────────────

        var permissionDefs = new[]
        {
            (PermissionNames.HealthRead,            "Read the detailed platform health endpoint"),
            (PermissionNames.UsersRead,             "Read platform user list"),
            (PermissionNames.UsersManage,           "Create, disable, and manage platform users"),
            (PermissionNames.RolesManage,           "Create, update, disable, and delete roles"),
            (PermissionNames.PermissionsManage,     "View and manage permission assignments"),
            (PermissionNames.ModulesManage,         "Register, disable, and manage platform modules"),
            (PermissionNames.ConfigurationRead,     "Read platform configuration (non-secret)"),
            (PermissionNames.AuditRead,             "Read the platform audit trail"),
            (PermissionNames.ConnectorsRead,        "Browse the platform API connector catalog and HTTP API connector instances"),
            (PermissionNames.ConnectorsManage,      "Import OpenAPI definitions and manage HTTP API connector drafts"),
            (PermissionNames.ConnectorsApprove,     "Approve, reject, and activate HTTP API connector instances"),
            (PermissionNames.IntegrationRead,       "Read integration endpoints, exchange history, and mappings"),
            (PermissionNames.IntegrationOperate,    "Trigger integration sync operations"),
            (PermissionNames.IntegrationAdminister, "Manage integration endpoints, mappings, and dead-letter outbox"),
        };

        var permissionMap = new Dictionary<string, PlatformPermission>(StringComparer.Ordinal);
        foreach (var (name, description) in permissionDefs)
        {
            var perm = await db.Permissions
                .FirstOrDefaultAsync(p => p.Name == name, cancellationToken);
            if (perm is null)
            {
                perm = new PlatformPermission { Id = Guid.NewGuid(), Name = name, Description = description };
                db.Permissions.Add(perm);
            }
            permissionMap[name] = perm;
        }

        // Flush permissions so IDs are available for FK references
        await db.SaveChangesAsync(cancellationToken);

        // ── 2. Upsert system roles ────────────────────────────────────────────

        // All manage permissions for the Admin / Administrator role
        var allManagePermissions = new[]
        {
            PermissionNames.HealthRead,
            PermissionNames.UsersRead,
            PermissionNames.UsersManage,
            PermissionNames.RolesManage,
            PermissionNames.PermissionsManage,
            PermissionNames.ModulesManage,
            PermissionNames.ConfigurationRead,
            PermissionNames.AuditRead,
            PermissionNames.ConnectorsRead,
            PermissionNames.ConnectorsManage,
            PermissionNames.ConnectorsApprove,
            PermissionNames.IntegrationRead,
            PermissionNames.IntegrationOperate,
            PermissionNames.IntegrationAdminister,
        };

        var roleDefs = new[]
        {
            (RoleNames.IntegrationReader,
             "Read-only access to integration endpoints and exchange history",
             new[] { PermissionNames.HealthRead, PermissionNames.IntegrationRead, PermissionNames.ConnectorsRead }),

            (RoleNames.IntegrationOperator,
             "Trigger integration sync operations (includes Reader permissions)",
             new[]
             {
                 PermissionNames.HealthRead,
                 PermissionNames.IntegrationRead,
                 PermissionNames.IntegrationOperate,
                 PermissionNames.ConnectorsRead
             }),

            (RoleNames.IntegrationAdmin,
             "Full integration management (includes Operator permissions)",
             allManagePermissions),

            (RoleNames.Administrator,
             "Platform administrator with full access",
             allManagePermissions),

            (RoleNames.Executive,
             "Executive dashboard user with read-only integration access",
             new[] { PermissionNames.HealthRead, PermissionNames.IntegrationRead, PermissionNames.ConnectorsRead }),

            (RoleNames.Manager,
             "Manager dashboard user with read-only integration access",
             new[] { PermissionNames.HealthRead, PermissionNames.IntegrationRead, PermissionNames.ConnectorsRead }),

            (RoleNames.Operator,
             "Operations dashboard user with integration operate access",
             new[]
             {
                 PermissionNames.HealthRead,
                 PermissionNames.IntegrationRead,
                 PermissionNames.IntegrationOperate,
                 PermissionNames.ConnectorsRead
             }),

            (RoleNames.Viewer,
             "View-only dashboard user",
             new[] { PermissionNames.HealthRead, PermissionNames.IntegrationRead, PermissionNames.ConnectorsRead }),
        };

        foreach (var (name, description, permNames) in roleDefs)
        {
            var role = await db.Roles
                .Include(r => r.RolePermissions)
                .FirstOrDefaultAsync(r => r.Name == name, cancellationToken);

            if (role is null)
            {
                role = new PlatformRole
                {
                    Id           = Guid.NewGuid(),
                    Name         = name,
                    Description  = description,
                    IsSystem     = true,
                    IsDisabled   = false,
                    CreatedAtUtc = DateTimeOffset.UtcNow,
                };
                db.Roles.Add(role);
            }
            else
            {
                // Ensure IsSystem is pinned regardless of any previous mutation
                role.IsSystem = true;
            }

            // ── 3. Upsert role-permission assignments ─────────────────────────

            foreach (var permName in permNames)
            {
                if (!permissionMap.TryGetValue(permName, out var perm))
                {
                    continue;
                }

                var alreadyLinked = role.RolePermissions
                    .Any(rp => rp.PermissionId == perm.Id);

                if (!alreadyLinked)
                {
                    db.RolePermissions.Add(new RolePermission
                    {
                        RoleId       = role.Id,
                        PermissionId = perm.Id,
                    });
                }
            }
        }

        await db.SaveChangesAsync(cancellationToken);
    }
}
