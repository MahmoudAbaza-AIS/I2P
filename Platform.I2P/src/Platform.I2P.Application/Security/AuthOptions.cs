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
    public string[]? DevRoles { get; set; }

    /// <summary>Symmetric key for local JWT issuance when Authority is empty.</summary>
    public string? JwtSigningKey { get; set; }

    public bool RequireHttpsMetadata { get; set; } = true;

    /// <summary>First admin username. Override via <c>Platform__FirstAdmin__Username</c>.</summary>
    public string FirstAdminUsername { get; set; } = "admin";

    /// <summary>
    /// First admin password sourced from environment variable <c>Platform__FirstAdmin__Password</c>.
    /// Never stored in appsettings.
    /// </summary>
    public string? PasswordFromEnv { get; set; }
}

/// <summary>
/// Validates <see cref="AuthOptions"/> at startup. Outside Development, Authority or JwtSigningKey is required.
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
        if (!string.Equals(_environment, "Development", StringComparison.OrdinalIgnoreCase))
        {
            if (string.IsNullOrWhiteSpace(options.Authority) && string.IsNullOrWhiteSpace(options.JwtSigningKey))
            {
                return ValidateOptionsResult.Fail(
                    "Auth:Authority or Auth:JwtSigningKey is required outside Development. " +
                    "Configure an OIDC provider or a symmetric signing key.");
            }
        }

        return ValidateOptionsResult.Success;
    }
}
