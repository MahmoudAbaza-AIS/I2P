using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Platform.I2P.Application.Security;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Tests;

/// <summary>
/// Sprint-1 coverage: Login, Permissions, Audit, Users, Modules (I2P-162/164/93/175/166).
/// </summary>
public sealed class Sprint1AuthTests : IClassFixture<DevBearerApiFactory>
{
    private readonly DevBearerApiFactory _factory;

    public Sprint1AuthTests(DevBearerApiFactory factory) => _factory = factory;

    // ── Login ─────────────────────────────────────────────────────────────────

    [Fact]
    public async Task Login_Success_Returns_Token()
    {
        SeedUser(_factory, "loginuser", "P@ssword1!", disabled: false);
        var client = _factory.CreateClient();

        var response = await client.PostAsync(
            "/api/v1/platform/auth/login",
            Json(new { username = "loginuser", password = "P@ssword1!" }));

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        doc.RootElement.GetProperty("accessToken").GetString().Should().NotBeNullOrEmpty();
        doc.RootElement.GetProperty("tokenType").GetString().Should().Be("Bearer");
    }

    [Fact]
    public async Task Login_WrongPassword_Returns_401()
    {
        SeedUser(_factory, "badpwuser", "Correct!1", disabled: false);
        var client = _factory.CreateClient();

        var response = await client.PostAsync(
            "/api/v1/platform/auth/login",
            Json(new { username = "badpwuser", password = "WrongPassword" }));

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Login_DisabledUser_Returns_401()
    {
        SeedUser(_factory, "disableduser", "P@ssword1!", disabled: true);
        var client = _factory.CreateClient();

        var response = await client.PostAsync(
            "/api/v1/platform/auth/login",
            Json(new { username = "disableduser", password = "P@ssword1!" }));

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Login_NonexistentUser_Returns_401()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsync(
            "/api/v1/platform/auth/login",
            Json(new { username = "nosuchuser", password = "anything" }));

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Login_Jwt_Authorizes_PlatformHealth()
    {
        await SeedUserWithRolesAsync(
            _factory,
            "jwtreader",
            "P@ssword1!",
            [RoleSeed.RoleNames.IntegrationReader]);

        var client = _factory.CreateClient();
        var loginResp = await client.PostAsync(
            "/api/v1/platform/auth/login",
            Json(new { username = "jwtreader", password = "P@ssword1!" }));
        loginResp.StatusCode.Should().Be(HttpStatusCode.OK);

        using var loginDoc = JsonDocument.Parse(await loginResp.Content.ReadAsStringAsync());
        var accessToken = loginDoc.RootElement.GetProperty("accessToken").GetString();
        accessToken.Should().NotBeNullOrEmpty();

        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", accessToken);

        var healthResp = await client.GetAsync("/api/v1/platform/health");
        var healthBody = await healthResp.Content.ReadAsStringAsync();
        healthResp.StatusCode.Should().Be(HttpStatusCode.OK,
            $"www-authenticate={string.Join(" | ", healthResp.Headers.WwwAuthenticate)}; body={healthBody}");

        var exchangesResp = await client.GetAsync("/api/v1/integration/sync/exchanges");
        exchangesResp.StatusCode.Should().Be(HttpStatusCode.OK,
            $"body={await exchangesResp.Content.ReadAsStringAsync()}");
    }

    [Fact]
    public async Task Login_Jwt_Reader_Cannot_Trigger_Operator_Sync()
    {
        await SeedUserWithRolesAsync(
            _factory,
            "jwtreader2",
            "P@ssword1!",
            [RoleSeed.RoleNames.IntegrationReader]);

        var client = _factory.CreateClient();
        var loginResp = await client.PostAsync(
            "/api/v1/platform/auth/login",
            Json(new { username = "jwtreader2", password = "P@ssword1!" }));
        loginResp.StatusCode.Should().Be(HttpStatusCode.OK);

        using var loginDoc = JsonDocument.Parse(await loginResp.Content.ReadAsStringAsync());
        var accessToken = loginDoc.RootElement.GetProperty("accessToken").GetString();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", accessToken);

        var syncResp = await client.PostAsync(
            "/api/v1/integration/sync/erp/purchase-orders",
            Json(new { endpointId = Guid.NewGuid(), purchaseOrderNumber = "PO-1" }));

        syncResp.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    // ── Permissions ───────────────────────────────────────────────────────────

    [Fact]
    public async Task Permissions_List_Requires_Auth()
    {
        var client = _factory.CreateClient();
        var response = await client.GetAsync("/api/v1/platform/permissions");
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Permissions_List_Admin_Returns_OK()
    {
        var client = AdminClient();
        var response = await client.GetAsync("/api/v1/platform/permissions");
        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    // ── Audit ─────────────────────────────────────────────────────────────────

    [Fact]
    public async Task Audit_Requires_Auth()
    {
        var client = _factory.CreateClient();
        var response = await client.GetAsync("/api/v1/platform/audit");
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Audit_Admin_Returns_OK()
    {
        var client = AdminClient();
        var response = await client.GetAsync("/api/v1/platform/audit");
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        doc.RootElement.GetProperty("items").ValueKind.Should().Be(JsonValueKind.Array);
    }

    [Fact]
    public async Task Audit_Reader_Returns_403()
    {
        await using var readerFactory = DevBearerApiFactory.WithRoles(I2PAuthPolicies.Roles.Reader);
        var client = readerFactory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var response = await client.GetAsync("/api/v1/platform/audit");
        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    // ── Users ─────────────────────────────────────────────────────────────────

    [Fact]
    public async Task Users_Create_And_List()
    {
        var client = AdminClient();
        var uniqueName = "testuser-" + Guid.NewGuid().ToString("N")[..8];

        var createResp = await client.PostAsync(
            "/api/v1/platform/users",
            Json(new { userName = uniqueName, password = "StrongP@ss1!", displayName = "Test User" }));

        createResp.StatusCode.Should().Be(HttpStatusCode.Created,
            $"body: {await createResp.Content.ReadAsStringAsync()}");

        var listResp = await client.GetAsync("/api/v1/platform/users");
        listResp.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Users_Disable()
    {
        var client = AdminClient();
        var uniqueName = "disableme-" + Guid.NewGuid().ToString("N")[..8];

        var createResp = await client.PostAsync(
            "/api/v1/platform/users",
            Json(new { userName = uniqueName, password = "StrongP@ss1!" }));
        createResp.StatusCode.Should().Be(HttpStatusCode.Created);

        var json = await createResp.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        var id = doc.RootElement.GetProperty("id").GetGuid();

        var disableResp = await client.PostAsync(
            $"/api/v1/platform/users/{id}/disable",
            new StringContent(""));
        disableResp.StatusCode.Should().Be(HttpStatusCode.NoContent);
    }

    // ── Module token ──────────────────────────────────────────────────────────

    [Fact]
    public async Task ModuleToken_Success()
    {
        SeedModule(_factory, "test-module-s1", "test-secret-123", disabled: false);
        var client = _factory.CreateClient();

        var response = await client.PostAsync(
            "/api/v1/platform/auth/token",
            Json(new { clientId = "test-module-s1", clientSecret = "test-secret-123" }));

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        doc.RootElement.GetProperty("accessToken").GetString().Should().NotBeNullOrEmpty();
    }

    [Fact]
    public async Task ModuleToken_DisabledModule_Returns_401()
    {
        SeedModule(_factory, "disabled-module", "test-secret-456", disabled: true);
        var client = _factory.CreateClient();

        var response = await client.PostAsync(
            "/api/v1/platform/auth/token",
            Json(new { clientId = "disabled-module", clientSecret = "test-secret-456" }));

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task ModuleToken_WrongSecret_Returns_401()
    {
        SeedModule(_factory, "wrong-secret-mod", "correct-secret", disabled: false);
        var client = _factory.CreateClient();

        var response = await client.PostAsync(
            "/api/v1/platform/auth/token",
            Json(new { clientId = "wrong-secret-mod", clientSecret = "wrong-secret" }));

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    // ── Modules controller ────────────────────────────────────────────────────

    [Fact]
    public async Task Modules_List_Requires_Auth()
    {
        var client = _factory.CreateClient();
        var response = await client.GetAsync("/api/v1/platform/modules");
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Modules_Register_And_List()
    {
        var client = AdminClient();
        var uniqueId = "mod-" + Guid.NewGuid().ToString("N")[..8];

        var registerResp = await client.PostAsync(
            "/api/v1/platform/modules",
            Json(new { clientId = uniqueId, clientSecret = "s3cret!!", name = "Test Module " + uniqueId, scopes = "test:read" }));

        registerResp.StatusCode.Should().Be(HttpStatusCode.Created,
            $"body: {await registerResp.Content.ReadAsStringAsync()}");

        var listResp = await client.GetAsync("/api/v1/platform/modules");
        listResp.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private HttpClient AdminClient()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);
        return client;
    }

    private static StringContent Json(object obj) =>
        new(JsonSerializer.Serialize(obj), Encoding.UTF8, "application/json");

    private static readonly PasswordHasher<string> Hasher = new();

    private static void SeedUser(DevBearerApiFactory factory, string username, string password, bool disabled)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<I2PDbContext>();
        db.Database.EnsureCreated();

        if (db.Users.Any(u => u.UserName == username)) return;

        db.Users.Add(new PlatformUser
        {
            Id = Guid.NewGuid(),
            UserName = username,
            PasswordHash = Hasher.HashPassword(username, password),
            DisplayName = username,
            TenantId = "tenant-test",
            IsDisabled = disabled,
            IsSystem = false,
            CreatedAtUtc = DateTimeOffset.UtcNow
        });
        db.SaveChanges();
    }

    private static async Task SeedUserWithRolesAsync(
        DevBearerApiFactory factory,
        string username,
        string password,
        IEnumerable<string> roleNames)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<I2PDbContext>();
        db.Database.EnsureCreated();
        await RoleSeed.EnsureSystemRolesAsync(db);

        if (db.Users.Any(u => u.UserName == username)) return;

        var user = new PlatformUser
        {
            Id = Guid.NewGuid(),
            UserName = username,
            PasswordHash = Hasher.HashPassword(username, password),
            DisplayName = username,
            TenantId = "tenant-test",
            IsDisabled = false,
            IsSystem = false,
            CreatedAtUtc = DateTimeOffset.UtcNow
        };
        db.Users.Add(user);

        foreach (var roleName in roleNames)
        {
            var role = db.Roles.First(r => r.Name == roleName);
            db.UserRoles.Add(new UserRole { UserId = user.Id, RoleId = role.Id });
        }

        await db.SaveChangesAsync();
    }

    private static void SeedModule(DevBearerApiFactory factory, string clientId, string secret, bool disabled)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<I2PDbContext>();
        db.Database.EnsureCreated();

        if (db.Modules.Any(m => m.ClientId == clientId)) return;

        db.Modules.Add(new PlatformModule
        {
            Id = Guid.NewGuid(),
            ClientId = clientId,
            ClientSecretHash = Hasher.HashPassword(clientId, secret),
            Name = $"Test {clientId}",
            IsDisabled = disabled,
            Scopes = "test:read",
            CreatedAtUtc = DateTimeOffset.UtcNow
        });
        db.SaveChanges();
    }
}
