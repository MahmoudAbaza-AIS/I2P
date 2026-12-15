namespace Platform.I2P.Domain.Entities;

/// <summary>
/// A fine-grained permission that can be granted to platform roles (I2P-163).
/// </summary>
public sealed class PlatformPermission
{
    public Guid Id { get; set; }

    /// <summary>Dot-separated permission name, e.g. <c>Platform.Health.Read</c>, <c>Integration.Read</c>.</summary>
    public string Name { get; set; } = string.Empty;

    public string? Description { get; set; }

    public ICollection<RolePermission> RolePermissions { get; set; } = new List<RolePermission>();
}
