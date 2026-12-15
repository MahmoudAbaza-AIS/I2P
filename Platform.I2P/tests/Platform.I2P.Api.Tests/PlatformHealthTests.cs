using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using FluentAssertions;
using Platform.I2P.Application.Security;

namespace Platform.I2P.Api.Tests;

/// <summary>
/// Coverage for the detailed platform health endpoint and readiness probe (I2P-170).
/// </summary>
public sealed class PlatformHealthTests : IClassFixture<DevBearerApiFactory>
{
    private readonly DevBearerApiFactory _factory;

    public PlatformHealthTests(DevBearerApiFactory factory) => _factory = factory;

    // ── /health/live ──────────────────────────────────────────────────────────

    [Fact]
    public async Task Health_Live_Returns_200_Anonymous()
    {
        var client = _factory.CreateClient();
        var response = await client.GetAsync("/health/live");
        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    // ── /health/ready ─────────────────────────────────────────────────────────

    [Fact]
    public async Task Health_Ready_Returns_Json_With_Status_Field()
    {
        var client = _factory.CreateClient();
        var response = await client.GetAsync("/health/ready");

        // May be Healthy or Unhealthy depending on messaging config — just verify JSON structure.
        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        doc.RootElement.TryGetProperty("status", out _).Should().BeTrue(
            "readiness response must include a 'status' field");
        doc.RootElement.TryGetProperty("results", out _).Should().BeTrue(
            "readiness response must include a 'results' field");
    }

    // ── GET api/v1/platform/health ────────────────────────────────────────────

    [Fact]
    public async Task Platform_Health_Anonymous_Returns_401()
    {
        var client = _factory.CreateClient();
        // No auth header
        var response = await client.GetAsync("/api/v1/platform/health");
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Platform_Health_Reader_Returns_200_With_Components()
    {
        await using var readerFactory = DevBearerApiFactory.WithRoles(I2PAuthPolicies.Roles.Reader);
        var client = readerFactory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var response = await client.GetAsync("/api/v1/platform/health");

        response.StatusCode.Should().Be(HttpStatusCode.OK);

        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;

        root.TryGetProperty("status", out _).Should().BeTrue();
        root.TryGetProperty("checkedAtUtc", out _).Should().BeTrue();
        root.TryGetProperty("components", out var components).Should().BeTrue();

        var componentNames = components.EnumerateArray()
            .Select(c => c.GetProperty("name").GetString())
            .ToArray();

        componentNames.Should().Contain("Platform");
        componentNames.Should().Contain("Database");
        componentNames.Should().Contain("Messaging");
    }

    [Fact]
    public async Task Platform_Health_Contains_NotAvailable_Components_For_Unbuilt_Services()
    {
        await using var readerFactory = DevBearerApiFactory.WithRoles(I2PAuthPolicies.Roles.Reader);
        var client = readerFactory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var response = await client.GetAsync("/api/v1/platform/health");
        response.StatusCode.Should().Be(HttpStatusCode.OK);

        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        var components = doc.RootElement.GetProperty("components").EnumerateArray().ToArray();

        string[] expectedNotAvailable = ["RTDB", "Historian", "AlarmService", "KpiService", "ScadaPlatform"];

        foreach (var name in expectedNotAvailable)
        {
            var component = components.FirstOrDefault(c =>
                c.GetProperty("name").GetString() == name);

            component.ValueKind.Should().NotBe(JsonValueKind.Undefined,
                $"component '{name}' should be present");
            component.GetProperty("status").GetString().Should().Be("NotAvailable",
                $"not-yet-built component '{name}' should report NotAvailable");
        }
    }

    [Fact]
    public async Task Platform_Health_Does_Not_Expose_Connection_Strings()
    {
        await using var readerFactory = DevBearerApiFactory.WithRoles(I2PAuthPolicies.Roles.Reader);
        var client = readerFactory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var response = await client.GetAsync("/api/v1/platform/health");
        var json = await response.Content.ReadAsStringAsync();

        json.Should().NotContainAny(
            ["Password=", "password=", "Server=", "Data Source=", "ConnectionString"],
            "health response must never contain connection string fragments");
    }

    [Fact]
    public async Task Platform_Health_Wrong_Role_Only_Returns_403()
    {
        // A user with no recognized role (empty roles) should get 403 (authenticated but no role).
        await using var noRoleFactory = DevBearerApiFactory.WithRoles();
        var client = noRoleFactory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var response = await client.GetAsync("/api/v1/platform/health");
        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }
}
