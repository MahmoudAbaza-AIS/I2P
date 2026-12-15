namespace Platform.I2P.Domain.Entities;

/// <summary>
/// A registered platform module for client-credentials authentication (I2P-166).
/// </summary>
public sealed class PlatformModule
{
    public Guid Id { get; set; }
    public string ClientId { get; set; } = string.Empty;
    public string ClientSecretHash { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public bool IsDisabled { get; set; }

    /// <summary>Comma-separated scope list (e.g. "dashboard:read,dashboard:write").</summary>
    public string Scopes { get; set; } = string.Empty;

    public DateTimeOffset CreatedAtUtc { get; set; }
    public DateTimeOffset? UpdatedAtUtc { get; set; }
}
