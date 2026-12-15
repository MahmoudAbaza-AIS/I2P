namespace Platform.I2P.Domain.Entities;

/// <summary>
/// A platform role that can be assigned to users (I2P-163).
/// System roles (<see cref="IsSystem"/> = true) cannot be renamed, disabled, or deleted.
/// </summary>
public sealed class PlatformRole
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }

    /// <summary>System roles are seeded on startup and are protected from mutation or deletion.</summary>
    public bool IsSystem { get; set; }

    public bool IsDisabled { get; set; }
    public DateTimeOffset CreatedAtUtc { get; set; }
    public DateTimeOffset? UpdatedAtUtc { get; set; }

    public ICollection<RolePermission> RolePermissions { get; set; } = new List<RolePermission>();
}
