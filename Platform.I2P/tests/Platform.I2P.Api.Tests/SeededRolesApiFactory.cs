using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Tests;

/// <summary>
/// WebApplicationFactory that exposes a seeded system role for I2P-163 protection tests.
/// Seed is called explicitly via <see cref="EnsureSeeded"/> after the host is built.
/// </summary>
public sealed class SeededRolesApiFactory
    : Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program>
{
    public Guid SystemRoleId { get; } = Guid.NewGuid();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.ConfigureAppConfiguration((_, config) =>
        {
            config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:I2P"]              = "not-used",
                ["Auth:Authority"]                     = "",
                ["Auth:DevBearerToken"]                = DevBearerApiFactory.DevToken,
                ["Auth:DevTenantId"]                   = "tenant-test",
                ["Auth:DefaultTenantId"]               = "tenant-test",
                ["Auth:AllowLocalPasswordAuth"]        = "true",
                ["Auth:DevRoles:0"]                    = Platform.I2P.Application.Security.I2PAuthPolicies.Roles.Admin,
                ["Auth:DevRoles:1"]                    = Platform.I2P.Application.Security.I2PAuthPolicies.Roles.Administrator,
                ["Auth:JwtSigningKey"]                 = DevBearerApiFactory.TestJwtSigningKey,
                ["Database:ApplyMigrationsOnStartup"]  = "false",
                ["Messaging:RabbitMq:Host"]            = ""
            });
        });

        builder.ConfigureServices(services =>
        {
            DevBearerApiFactory.ReplaceDbContext(services);
            DevBearerApiFactory.DisableOutboxDeliveryHostedServices(services);
        });
    }

    /// <summary>Call once after the first <see cref="CreateClient"/> to seed the system role.</summary>
    public void EnsureSeeded()
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<I2PDbContext>();
        db.Database.EnsureCreated();

        if (!db.Roles.Any(r => r.Id == SystemRoleId))
        {
            db.Roles.Add(new PlatformRole
            {
                Id           = SystemRoleId,
                Name         = $"SystemTest-{SystemRoleId:N}",
                Description  = "System role seeded by test",
                IsSystem     = true,
                IsDisabled   = false,
                CreatedAtUtc = DateTimeOffset.UtcNow
            });
            db.SaveChanges();
        }
    }
}
