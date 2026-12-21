using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Tests;

public sealed class UserSeedTests
{
    [Fact]
    public async Task Development_Seed_Is_Idempotent()
    {
        await using var db = CreateDb();
        await RoleSeed.EnsureSystemRolesAsync(db);

        var env = new FakeHostEnvironment { EnvironmentName = Environments.Development };
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Auth:DevTenantId"] = "tenant-test",
                ["Auth:DefaultTenantId"] = "tenant-test",
            })
            .Build();
        var logger = NullLogger.Instance;

        await UserSeed.EnsureFirstAdminAsync(db, config, env, logger);
        await UserSeed.EnsureDevelopmentUsersAsync(db, config, env, logger);

        var firstCount = await db.Users.CountAsync();
        firstCount.Should().Be(6);

        await UserSeed.EnsureFirstAdminAsync(db, config, env, logger);
        await UserSeed.EnsureDevelopmentUsersAsync(db, config, env, logger);

        (await db.Users.CountAsync()).Should().Be(firstCount);
        (await db.Users.CountAsync(u => u.UserName == UserSeed.DevelopmentUserNames.Admin)).Should().Be(1);
        (await db.Users.CountAsync(u => u.UserName == UserSeed.DevelopmentUserNames.Executive)).Should().Be(1);
        (await db.Users.CountAsync(u => u.UserName == UserSeed.DevelopmentUserNames.Manager)).Should().Be(1);
        (await db.Users.CountAsync(u => u.UserName == UserSeed.DevelopmentUserNames.Operator)).Should().Be(1);
        (await db.Users.CountAsync(u => u.UserName == UserSeed.DevelopmentUserNames.Viewer)).Should().Be(1);
        (await db.Users.CountAsync(u => u.UserName == UserSeed.DevelopmentUserNames.Inactive)).Should().Be(1);

        var inactive = await db.Users.SingleAsync(u => u.UserName == UserSeed.DevelopmentUserNames.Inactive);
        inactive.IsDisabled.Should().BeTrue();
    }

    [Fact]
    public async Task Development_Seed_Skipped_Outside_Development()
    {
        await using var db = CreateDb();
        await RoleSeed.EnsureSystemRolesAsync(db);

        var env = new FakeHostEnvironment { EnvironmentName = Environments.Production };
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Auth:DefaultTenantId"] = "tenant-prod",
            })
            .Build();
        var logger = NullLogger.Instance;

        await UserSeed.EnsureDevelopmentUsersAsync(db, config, env, logger);

        (await db.Users.CountAsync()).Should().Be(0);
    }

    private static I2PDbContext CreateDb()
    {
        var options = new DbContextOptionsBuilder<I2PDbContext>()
            .UseInMemoryDatabase("user-seed-" + Guid.NewGuid().ToString("N"))
            .Options;
        return new I2PDbContext(options);
    }

    private sealed class FakeHostEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;
        public string ApplicationName { get; set; } = "UserSeedTests";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
