using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Infrastructure.Persistence;

/// <summary>
/// Seeds the Executive Dashboard module on startup (I2P-166).
/// Must run after <see cref="RoleSeed.EnsureSystemRolesAsync"/>.
/// </summary>
public static class ModuleSeed
{
    private static readonly PasswordHasher<string> SecretHasher = new();

    public static async Task EnsureExecutiveDashboardAsync(
        I2PDbContext db,
        IConfiguration configuration,
        IHostEnvironment environment,
        ILogger logger,
        CancellationToken cancellationToken = default)
    {
        const string clientId = "executive-dashboard";

        var existing = await db.Modules
            .FirstOrDefaultAsync(m => m.ClientId == clientId, cancellationToken);

        if (existing is not null)
        {
            return;
        }

        var secret = Environment.GetEnvironmentVariable("Platform__Modules__ExecutiveDashboard__ClientSecret");

        if (string.IsNullOrWhiteSpace(secret))
        {
            if (!environment.IsDevelopment())
            {
                logger.LogWarning(
                    "Platform__Modules__ExecutiveDashboard__ClientSecret not set — skipping Executive Dashboard module seed outside Development.");
                return;
            }

            secret = "dev-exec-dashboard-secret-change-me";
            logger.LogWarning(
                "Using default development secret for Executive Dashboard module. " +
                "NEVER use this in production — set Platform__Modules__ExecutiveDashboard__ClientSecret.");
        }

        var module = new PlatformModule
        {
            Id = Guid.NewGuid(),
            ClientId = clientId,
            ClientSecretHash = SecretHasher.HashPassword(clientId, secret),
            Name = "Executive Dashboard",
            IsDisabled = false,
            Scopes = "dashboard:read",
            CreatedAtUtc = DateTimeOffset.UtcNow,
        };

        db.Modules.Add(module);
        await db.SaveChangesAsync(cancellationToken);

        logger.LogInformation("Seeded Executive Dashboard module (clientId={ClientId}, id={ModuleId})", clientId, module.Id);
    }
}
