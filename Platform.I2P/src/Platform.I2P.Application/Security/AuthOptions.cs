using Microsoft.Extensions.Options;

namespace Platform.I2P.Application.Security;

/// <summary>
/// Strongly-typed auth configuration (I2P-168).
/// Validated on startup via <see cref="AuthOptionsValidator"/>.
/// </summary>
public sealed class AuthOptions
{
    public const string SectionName = "Auth";

    public string? Authority { get; set; }
    public string Audience { get; set; } = "platform-i2p";
    public string? DevBearerToken { get; set; }
    public string? DevTenantId { get; set; }
    public string? DefaultTenantId { get; set; }
    public string[]? DevRoles { get; set; }

    /// <summary>Symmetric key for local JWT issuance when Authority is empty.</summary>
    public string? JwtSigningKey { get; set; }

    public bool RequireHttpsMetadata { get; set; } = true;

    /// <summary>
    /// When true, username/password and module client-secret login issue local JWTs.
    /// Defaults to false outside Development (IdP delegation). Opt-in for transitional QA only.
    /// </summary>
    public bool AllowLocalPasswordAuth { get; set; }

    /// <summary>First admin username. Override via <c>Platform__FirstAdmin__Username</c>.</summary>
    public string FirstAdminUsername { get; set; } = "admin";

    /// <summary>
    /// First admin password sourced from environment variable <c>Platform__FirstAdmin__Password</c>.
    /// Never stored in appsettings.
    /// </summary>
    public string? PasswordFromEnv { get; set; }
}

/// <summary>
/// Validates <see cref="AuthOptions"/> at startup.
/// Outside Development: require Auth:Authority, or an explicit local-auth opt-in with JwtSigningKey.
/// </summary>
public sealed class AuthOptionsValidator : IValidateOptions<AuthOptions>
{
    private readonly string _environment;

    public AuthOptionsValidator(Microsoft.Extensions.Hosting.IHostEnvironment environment)
    {
        _environment = environment.EnvironmentName;
    }

    public ValidateOptionsResult Validate(string? name, AuthOptions options)
    {
        if (string.Equals(_environment, "Development", StringComparison.OrdinalIgnoreCase))
        {
            return ValidateOptionsResult.Success;
        }

        if (!string.IsNullOrWhiteSpace(options.Authority))
        {
            return ValidateOptionsResult.Success;
        }

        if (options.AllowLocalPasswordAuth && !string.IsNullOrWhiteSpace(options.JwtSigningKey))
        {
            return ValidateOptionsResult.Success;
        }

        return ValidateOptionsResult.Fail(
            "Auth:Authority is required outside Development (IdP delegation). " +
            "For transitional local JWT only, set Auth:AllowLocalPasswordAuth=true and Auth:JwtSigningKey.");
    }
}
