namespace Platform.I2P.Domain.Entities;

/// <summary>
/// A local platform user with password-based authentication (I2P-175).
/// </summary>
public sealed class PlatformUser
{
    public Guid Id { get; set; }
    public string UserName { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public string? DisplayName { get; set; }

    /// <summary>Tenant scope stamped onto issued JWTs (FR-SEC-002).</summary>
    public string TenantId { get; set; } = string.Empty;

    public bool IsDisabled { get; set; }

    /// <summary>System users are seeded and cannot be deleted.</summary>
    public bool IsSystem { get; set; }

    public DateTimeOffset CreatedAtUtc { get; set; }
    public DateTimeOffset? UpdatedAtUtc { get; set; }

    public string? Email { get; set; }

    /// <summary>Account appearance preference: light, dark, or high-contrast.</summary>
    public string? ThemePreference { get; set; }

    /// <summary>Account language preference: en or ar.</summary>
    public string? LanguagePreference { get; set; }

    public bool SidebarCollapsed { get; set; }

    /// <summary>Default connector display: list or tree.</summary>
    public string? ConnectorViewPreference { get; set; }

    public ICollection<UserRole> UserRoles { get; set; } = new List<UserRole>();
}
