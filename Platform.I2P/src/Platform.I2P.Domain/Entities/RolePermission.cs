namespace Platform.I2P.Domain.Entities;

/// <summary>
/// Join entity linking a <see cref="PlatformRole"/> to a <see cref="PlatformPermission"/> (I2P-163).
/// </summary>
public sealed class RolePermission
{
    public Guid RoleId { get; set; }
    public Guid PermissionId { get; set; }

    public PlatformRole Role { get; set; } = null!;
    public PlatformPermission Permission { get; set; } = null!;
}
