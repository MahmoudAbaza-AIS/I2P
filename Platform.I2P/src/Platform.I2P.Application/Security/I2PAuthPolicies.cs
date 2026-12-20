namespace Platform.I2P.Application.Security;

public static class I2PAuthPolicies
{
    public const string Reader = "Integration.Reader";
    public const string Operator = "Integration.Operator";
    public const string Admin = "Integration.Admin";

    /// <summary>Grants access to the detailed platform health endpoint (I2P-165/I2P-170).</summary>
    public const string HealthRead = "Platform.Health.Read";

    // Sprint-1 permission-based policies (I2P-164)
    public const string UsersManage = "Platform.Users.Manage";
    public const string RolesManage = "Platform.Roles.Manage";
    public const string PermissionsManage = "Platform.Permissions.Manage";
    public const string ModulesManage = "Platform.Modules.Manage";
    public const string ConfigurationRead = "Platform.Configuration.Read";
    public const string AuditRead = "Platform.Audit.Read";
    public const string ConnectorsRead = "Platform.Connectors.Read";
    public const string ConnectorsManage = "Platform.Connectors.Manage";
    public const string ConnectorsApprove = "Platform.Connectors.Approve";
    /// <summary>Server-side test / mapping preview (Operator or Manage).</summary>
    public const string ConnectorsTest = "Platform.Connectors.Test";
    /// <summary>Activate requires Approve or Manage.</summary>
    public const string ConnectorsActivate = "Platform.Connectors.Activate";

    public static class Roles
    {
        public const string Reader = "Integration.Reader";
        public const string Operator = "Integration.Operator";
        public const string Admin = "Integration.Admin";
        public const string Administrator = "Administrator";
    }

    public static class ClaimTypes
    {
        public const string TenantId = "tenant_id";
        public const string Subject = "sub";
        /// <summary>Fine-grained permission claim for future RBAC expansion (I2P-165).</summary>
        public const string Permission = "permission";
        public const string ClientId = "client_id";
        public const string ModuleId = "module_id";
        public const string Scope = "scope";
    }

    /// <summary>Fine-grained permission values used in <see cref="ClaimTypes.Permission"/> claims (I2P-165).</summary>
    public static class Permissions
    {
        /// <summary>Allows reading the detailed platform health endpoint.</summary>
        public const string HealthRead = "Platform.Health.Read";

        public const string UsersRead = "Platform.Users.Read";
        public const string UsersManage = "Platform.Users.Manage";
        public const string RolesManage = "Platform.Roles.Manage";
        public const string PermissionsManage = "Platform.Permissions.Manage";
        public const string ModulesManage = "Platform.Modules.Manage";
        public const string ConfigurationRead = "Platform.Configuration.Read";
        public const string AuditRead = "Platform.Audit.Read";
        public const string ConnectorsRead = "Platform.Connectors.Read";
        public const string ConnectorsManage = "Platform.Connectors.Manage";
        public const string ConnectorsApprove = "Platform.Connectors.Approve";

        public const string IntegrationRead = "Integration.Read";
        public const string IntegrationOperate = "Integration.Operate";
        public const string IntegrationAdminister = "Integration.Administer";
    }
}

public interface ICurrentUserContext
{
    string Subject { get; }
    string TenantId { get; }
    bool IsAuthenticated { get; }
    bool IsInRole(string role);
}

public interface IAccessTokenProvider
{
    /// <summary>
    /// Returns a short-lived access token for the given secret reference.
    /// Never returns a hardcoded fallback; throws if the secret cannot be resolved.
    /// </summary>
    Task<string> GetAccessTokenAsync(string secretReference, CancellationToken cancellationToken = default);
}
