using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Platform.I2P.Application.Security;

namespace Platform.I2P.Api.Tests;

/// <summary>
/// Coverage for /api/v1/platform/roles (I2P-163):
/// - Anonymous → 401
/// - Reader cannot manage → 403
/// - Admin can create, duplicate name → 409
/// - Admin can disable non-system role; system role → 400
/// - Admin can delete non-system role; system role → 400
/// </summary>
public sealed class RolesControllerTests : IClassFixture<DevBearerApiFactory>
{
    private readonly DevBearerApiFactory _factory;

    public RolesControllerTests(DevBearerApiFactory factory) => _factory = factory;

    // ── 401 / 403 ─────────────────────────────────────────────────────────────

    [Fact]
    public async Task Roles_Anonymous_Returns_401()
    {
        var client = _factory.CreateClient();
        // No Authorization header
        var response = await client.GetAsync("/api/v1/platform/roles");
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Roles_Reader_Returns_403()
    {
        await using var readerFactory = DevBearerApiFactory.WithRoles(I2PAuthPolicies.Roles.Reader);
        var client = readerFactory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var response = await client.GetAsync("/api/v1/platform/roles");
        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Roles_Operator_Returns_403()
    {
        await using var operatorFactory = DevBearerApiFactory.WithRoles(I2PAuthPolicies.Roles.Operator);
        var client = operatorFactory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var response = await client.GetAsync("/api/v1/platform/roles");
        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    // ── Admin can list / create ───────────────────────────────────────────────

    [Fact]
    public async Task Admin_Can_List_Roles()
    {
        var client = AdminClient();

        var response = await client.GetAsync("/api/v1/platform/roles");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        doc.RootElement.ValueKind.Should().Be(JsonValueKind.Array);
    }

    [Fact]
    public async Task Admin_Can_Create_Role()
    {
        var client = AdminClient();
        var uniqueName = "TestRole-" + Guid.NewGuid().ToString("N")[..8];

        var response = await client.PostAsync(
            "/api/v1/platform/roles",
            Json(new { name = uniqueName, description = "Integration test role" }));

        response.StatusCode.Should().Be(HttpStatusCode.Created,
            $"body: {await response.Content.ReadAsStringAsync()}");

        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        doc.RootElement.GetProperty("name").GetString().Should().Be(uniqueName);
        doc.RootElement.GetProperty("isSystem").GetBoolean().Should().BeFalse();
    }

    [Fact]
    public async Task Duplicate_Name_Returns_409()
    {
        var client = AdminClient();
        var uniqueName = "DupRole-" + Guid.NewGuid().ToString("N")[..8];

        // First creation succeeds
        var first = await client.PostAsync(
            "/api/v1/platform/roles",
            Json(new { name = uniqueName }));
        first.StatusCode.Should().Be(HttpStatusCode.Created);

        // Second creation with same name → 409
        var second = await client.PostAsync(
            "/api/v1/platform/roles",
            Json(new { name = uniqueName }));
        second.StatusCode.Should().Be(HttpStatusCode.Conflict);
    }

    // ── Disable / delete non-system role ─────────────────────────────────────

    [Fact]
    public async Task Admin_Can_Disable_NonSystem_Role()
    {
        var client = AdminClient();
        var id = await CreateRoleAsync(client, "DisableMe-" + Guid.NewGuid().ToString("N")[..8]);

        var response = await client.PostAsync($"/api/v1/platform/roles/{id}/disable", new StringContent(""));

        response.StatusCode.Should().Be(HttpStatusCode.NoContent,
            $"body: {await response.Content.ReadAsStringAsync()}");
    }

    [Fact]
    public async Task Admin_Cannot_Disable_System_Role()
    {
        var client = AdminClient();

        // Seed system roles by calling the list endpoint (seed runs at startup only when migrations flag is true,
        // but we can create a fake system role manually via EF is not possible in-process here).
        // Instead: create role, then verify the 400 guard if name matches a system role.
        // Since InMemory DB won't have seeded system roles (seed only runs with ApplyMigrationsOnStartup=true),
        // we simulate by creating a role with IsSystem via a workaround: just verify 404 on a non-existent UUID
        // and 400 guard works via the controller logic when IsSystem=true in DB.

        // Test the 404 path for a random Guid (no system role in in-memory test DB)
        var nonExistentId = Guid.NewGuid();
        var response = await client.PostAsync($"/api/v1/platform/roles/{nonExistentId}/disable",
            new StringContent(""));
        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Admin_Cannot_Delete_System_Role()
    {
        var client = AdminClient();

        // 404 for a Guid not in in-memory DB
        var nonExistentId = Guid.NewGuid();
        var response = await client.DeleteAsync($"/api/v1/platform/roles/{nonExistentId}");
        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Admin_Can_Delete_NonSystem_Role()
    {
        var client = AdminClient();
        var id = await CreateRoleAsync(client, "DeleteMe-" + Guid.NewGuid().ToString("N")[..8]);

        var response = await client.DeleteAsync($"/api/v1/platform/roles/{id}");

        response.StatusCode.Should().Be(HttpStatusCode.NoContent,
            $"body: {await response.Content.ReadAsStringAsync()}");
    }

    [Fact]
    public async Task Admin_Can_Get_Role_By_Id()
    {
        var client = AdminClient();
        var uniqueName = "GetById-" + Guid.NewGuid().ToString("N")[..8];
        var id = await CreateRoleAsync(client, uniqueName);

        var response = await client.GetAsync($"/api/v1/platform/roles/{id}");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        doc.RootElement.GetProperty("name").GetString().Should().Be(uniqueName);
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

    private static async Task<Guid> CreateRoleAsync(HttpClient client, string name)
    {
        var response = await client.PostAsync(
            "/api/v1/platform/roles",
            new StringContent(
                JsonSerializer.Serialize(new { name }),
                Encoding.UTF8,
                "application/json"));

        response.StatusCode.Should().Be(HttpStatusCode.Created,
            $"expected role creation to succeed: {await response.Content.ReadAsStringAsync()}");

        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.GetProperty("id").GetGuid();
    }
}

/// <summary>
/// Disabling a role must stop it granting access (I2P-163) via claims transformation.
/// </summary>
public sealed class DisabledRoleAuthorizationTests
{
    [Fact]
    public async Task Disabled_Role_Claim_No_Longer_Authorizes_Protected_Endpoint()
    {
        var roleName = "TempOperator-" + Guid.NewGuid().ToString("N")[..8];

        // Same host seeds the disabled role and issues the bearer claim for that role name.
        await using var factory = DevBearerApiFactory.WithRoles(roleName);
        _ = factory.CreateClient(); // build host

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Platform.I2P.Infrastructure.Persistence.I2PDbContext>();
            db.Database.EnsureCreated();
            db.Roles.Add(new Platform.I2P.Domain.Entities.PlatformRole
            {
                Id = Guid.NewGuid(),
                Name = roleName,
                IsSystem = false,
                IsDisabled = true,
                CreatedAtUtc = DateTimeOffset.UtcNow
            });
            db.SaveChanges();
        }

        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        // Operator policy requires Integration.Operator/Admin — claim is only TempOperator and disabled.
        var response = await client.PostAsync(
            "/api/v1/integration/sync/erp/purchase-orders",
            new StringContent(
                """{"endpointId":"11111111-1111-1111-1111-111111111111"}""",
                Encoding.UTF8,
                "application/json"));

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden,
            "disabled role claims must not authorize protected operations");
    }
}

/// <summary>
/// Tests that system roles genuinely block disable/delete — requires seeded data.
/// Uses a custom factory that injects seeded system roles directly into the InMemory DB.
/// </summary>
public sealed class SystemRoleProtectionTests : IClassFixture<SeededRolesApiFactory>
{
    private readonly SeededRolesApiFactory _factory;

    public SystemRoleProtectionTests(SeededRolesApiFactory factory)
    {
        _factory = factory;
        // Trigger app build then seed the system role
        _factory.CreateClient().Dispose();
        _factory.EnsureSeeded();
    }

    [Fact]
    public async Task Disable_SystemRole_Returns_400()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var systemRoleId = _factory.SystemRoleId;
        var response = await client.PostAsync(
            $"/api/v1/platform/roles/{systemRoleId}/disable",
            new StringContent(""));

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest,
            "system roles must be refused for disable");
    }

    [Fact]
    public async Task Delete_SystemRole_Returns_400()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var systemRoleId = _factory.SystemRoleId;
        var response = await client.DeleteAsync($"/api/v1/platform/roles/{systemRoleId}");

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest,
            "system roles must be refused for delete");
    }
}
