namespace Platform.I2P.Domain.Entities;

/// <summary>
/// Join entity linking a <see cref="PlatformUser"/> to a <see cref="PlatformRole"/> (I2P-175).
/// </summary>
public sealed class UserRole
{
    public Guid UserId { get; set; }
    public Guid RoleId { get; set; }

    public PlatformUser User { get; set; } = null!;
    public PlatformRole Role { get; set; } = null!;
}
