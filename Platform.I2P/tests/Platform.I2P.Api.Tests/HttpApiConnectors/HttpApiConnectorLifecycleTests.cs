using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Tests.HttpApiConnectors;

public sealed class HttpApiConnectorLifecycleTests
{
    [Fact]
    public async Task Draft_And_Pending_Never_Invoke_Outbound_Connector()
    {
        await using var factory = new HttpApiTestFactory();
        var client = Authed(factory);
        var connector = factory.Connector;

        var create = await client.PostAsJsonAsync(
            "/api/v1/platform/connectors/http-api-instances",
            DraftRequest("Draft A", "https://customer.example.com/api/items"));
        create.StatusCode.Should().Be(HttpStatusCode.Created);
        var id = (await create.Content.ReadFromJsonAsync<HttpApiConnectorIdDto>())!.Id;

        connector.CallCount.Should().Be(0);

        var requestApproval = await client.PostAsync(
            $"/api/v1/platform/connectors/http-api-instances/{id:D}/request-approval",
            null);
        requestApproval.StatusCode.Should().Be(HttpStatusCode.NoContent);
        connector.CallCount.Should().Be(0);

        var testWhilePending = await client.PostAsync(
            $"/api/v1/platform/connectors/http-api-instances/{id:D}/test",
            null);
        testWhilePending.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        connector.CallCount.Should().Be(0);
    }

    [Fact]
    public async Task Approve_Test_Activate_And_Destination_Change_Invalidates()
    {
        await using var factory = new HttpApiTestFactory();
        var client = Authed(factory);

        var create = await client.PostAsJsonAsync(
            "/api/v1/platform/connectors/http-api-instances",
            DraftRequest("Live Path", "https://customer.example.com/v1/orders"));
        var id = (await create.Content.ReadFromJsonAsync<HttpApiConnectorIdDto>())!.Id;

        (await client.PostAsync(
            $"/api/v1/platform/connectors/http-api-instances/{id:D}/request-approval", null))
            .StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await client.PostAsync(
            $"/api/v1/platform/connectors/http-api-instances/{id:D}/approve", null))
            .StatusCode.Should().Be(HttpStatusCode.NoContent);

        var test = await client.PostAsync(
            $"/api/v1/platform/connectors/http-api-instances/{id:D}/test", null);
        test.StatusCode.Should().Be(HttpStatusCode.OK);
        factory.Connector.CallCount.Should().Be(1);
        var testBody = await test.Content.ReadFromJsonAsync<HttpApiConnectorTestResultDto>();
        testBody!.Succeeded.Should().BeTrue();

        (await client.PostAsync(
            $"/api/v1/platform/connectors/http-api-instances/{id:D}/activate", null))
            .StatusCode.Should().Be(HttpStatusCode.NoContent);

        var detail = await client.GetFromJsonAsync<HttpApiConnectorDetailDto>(
            $"/api/v1/platform/connectors/http-api-instances/{id:D}");
        detail!.Status.Should().Be("Active");

        var update = await client.PutAsJsonAsync(
            $"/api/v1/platform/connectors/http-api-instances/{id:D}",
            new UpdateHttpApiConnectorDraftRequest(
                "Live Path",
                "GET",
                "/v1/orders",
                "https://other.example.com/v1/orders",
                [],
                "None",
                null,
                null,
                null,
                "PublicHttps",
                null));
        update.StatusCode.Should().Be(HttpStatusCode.NoContent);

        detail = await client.GetFromJsonAsync<HttpApiConnectorDetailDto>(
            $"/api/v1/platform/connectors/http-api-instances/{id:D}");
        detail!.Status.Should().Be("Draft");
        detail.HasValidApproval.Should().BeFalse();

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<I2PDbContext>();
        db.AuditRecords.Should().Contain(a => a.Action == "HttpApiConnectorApprovalInvalidated");
        db.AuditRecords.Should().Contain(a => a.Action == "HttpApiConnectorTested");
        db.AuditRecords.Select(a => a.Details).Should().OnlyContain(d =>
            d == null || (!d.Contains("Bearer ", StringComparison.OrdinalIgnoreCase)
                          && !d.Contains("api-key", StringComparison.OrdinalIgnoreCase)));
    }

    [Fact]
    public async Task OpenApi_Selected_And_Manual_Drafts_Share_Equivalent_Shape()
    {
        await using var factory = new HttpApiTestFactory();
        var client = Authed(factory);
        var catalogId = Guid.NewGuid();

        var manual = await client.PostAsJsonAsync(
            "/api/v1/platform/connectors/http-api-instances",
            DraftRequest("Manual", "https://customer.example.com/items", sourceKind: "Manual"));
        var catalog = await client.PostAsJsonAsync(
            "/api/v1/platform/connectors/http-api-instances",
            DraftRequest(
                "Catalog",
                "https://customer.example.com/items",
                sourceKind: "OpenApiCatalog",
                apiConnectorId: catalogId,
                path: "/items"));

        manual.StatusCode.Should().Be(HttpStatusCode.Created);
        catalog.StatusCode.Should().Be(HttpStatusCode.Created);

        var manualId = (await manual.Content.ReadFromJsonAsync<HttpApiConnectorIdDto>())!.Id;
        var catalogDetailId = (await catalog.Content.ReadFromJsonAsync<HttpApiConnectorIdDto>())!.Id;

        var m = await client.GetFromJsonAsync<HttpApiConnectorDetailDto>(
            $"/api/v1/platform/connectors/http-api-instances/{manualId:D}");
        var c = await client.GetFromJsonAsync<HttpApiConnectorDetailDto>(
            $"/api/v1/platform/connectors/http-api-instances/{catalogDetailId:D}");

        m!.HttpMethod.Should().Be(c!.HttpMethod);
        m.DestinationUrl.Should().Be(c.DestinationUrl);
        m.AuthScheme.Should().Be(c.AuthScheme);
        m.NetworkPathKind.Should().Be(c.NetworkPathKind);
        c.ApiConnectorId.Should().Be(catalogId);
        m.SourceKind.Should().Be("Manual");
        c.SourceKind.Should().Be("OpenApiCatalog");
    }

    [Fact]
    public async Task Reader_Browse_Manage_Denied_Approve_Requires_Admin()
    {
        await using var readerFactory = new HttpApiTestFactory(I2PAuthPolicies.Roles.Reader);
        var reader = Authed(readerFactory);

        var list = await reader.GetAsync("/api/v1/platform/connectors/http-api-instances");
        list.StatusCode.Should().Be(HttpStatusCode.OK);

        var create = await reader.PostAsJsonAsync(
            "/api/v1/platform/connectors/http-api-instances",
            DraftRequest("Nope", "https://customer.example.com/x"));
        create.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        await using var adminFactory = new HttpApiTestFactory();
        var admin = Authed(adminFactory);
        var created = await admin.PostAsJsonAsync(
            "/api/v1/platform/connectors/http-api-instances",
            DraftRequest("Needs Approval", "https://customer.example.com/x"));
        var id = (await created.Content.ReadFromJsonAsync<HttpApiConnectorIdDto>())!.Id;
        await admin.PostAsync(
            $"/api/v1/platform/connectors/http-api-instances/{id:D}/request-approval", null);

        await using var operatorOnly = new HttpApiTestFactory(I2PAuthPolicies.Roles.Operator);
        // Create via domain seed in operator host then attempt approve
        Guid seededId;
        using (var scope = operatorOnly.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<I2PDbContext>();
            var instance = HttpApiConnectorInstance.CreateDraft(
                "tenant-test",
                "Op Approve",
                HttpApiSourceKind.Manual,
                "GET",
                "/",
                "https://customer.example.com/x",
                [],
                HttpApiAuthScheme.None,
                HttpApiNetworkPathKind.PublicHttps,
                "seed");
            instance.RequestApproval();
            db.HttpApiConnectorInstances.Add(instance);
            await db.SaveChangesAsync();
            seededId = instance.Id;
        }

        var opClient = Authed(operatorOnly);
        var approve = await opClient.PostAsync(
            $"/api/v1/platform/connectors/http-api-instances/{seededId:D}/approve", null);
        approve.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var anon = adminFactory.CreateClient();
        (await anon.GetAsync("/api/v1/platform/connectors/http-api-instances"))
            .StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    private static HttpClient Authed(HttpApiTestFactory factory)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);
        return client;
    }

    private static CreateHttpApiConnectorDraftRequest DraftRequest(
        string name,
        string url,
        string sourceKind = "Manual",
        Guid? apiConnectorId = null,
        string path = "/") =>
        new(
            name,
            sourceKind,
            apiConnectorId,
            "GET",
            path,
            url,
            [],
            "None",
            null,
            null,
            null,
            "PublicHttps",
            null);
}

public sealed class RecordingHttpApiConnector : IHttpApiConnector
{
    public int CallCount { get; private set; }

    public Task<HttpApiConnectorExecutionResult> TestGetAsync(
        HttpApiConnectorInstance instance,
        CancellationToken cancellationToken = default)
    {
        CallCount++;
        return Task.FromResult(new HttpApiConnectorExecutionResult(
            200,
            "application/json",
            12,
            "$.id: string",
            true,
            null));
    }
}

public sealed class HttpApiTestFactory : WebApplicationFactory<Program>
{
    private readonly string[] _roles;
    public RecordingHttpApiConnector Connector { get; } = new();

    public HttpApiTestFactory(params string[] roles)
    {
        _roles = roles.Length == 0
            ?
            [
                I2PAuthPolicies.Roles.Admin,
                I2PAuthPolicies.Roles.Operator,
                I2PAuthPolicies.Roles.Reader,
                I2PAuthPolicies.Roles.Administrator
            ]
            : roles;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.ConfigureAppConfiguration((_, config) =>
        {
            var values = new Dictionary<string, string?>
            {
                ["ConnectionStrings:I2P"] = "Server=(localdb)\\mssqllocaldb;Database=I2P_HttpApiTests;Trusted_Connection=True;TrustServerCertificate=True",
                ["Auth:Authority"] = "",
                ["Auth:DevBearerToken"] = DevBearerApiFactory.DevToken,
                ["Auth:DevTenantId"] = "tenant-test",
                ["Auth:DefaultTenantId"] = "tenant-test",
                ["Auth:AllowLocalPasswordAuth"] = "true",
                ["Auth:JwtSigningKey"] = DevBearerApiFactory.TestJwtSigningKey,
                ["Auth:DevRoles:0"] = "",
                ["Auth:DevRoles:1"] = "",
                ["Auth:DevRoles:2"] = "",
                ["Auth:DevRoles:3"] = "",
                ["Auth:DevRoles:4"] = "",
                ["Database:ApplyMigrationsOnStartup"] = "false",
                ["Messaging:RabbitMq:Host"] = "",
                ["HttpApiConnectors:ProvisionedRoutes:site-a"] = "https://gateway.example.com/"
            };
            for (var i = 0; i < _roles.Length; i++)
            {
                values[$"Auth:DevRoles:{i}"] = _roles[i];
            }

            config.AddInMemoryCollection(values);
        });

        builder.ConfigureServices(services =>
        {
            DevBearerApiFactory.ReplaceDbContext(services);
            DevBearerApiFactory.DisableOutboxDeliveryHostedServices(services);
            services.RemoveAll<IHttpApiConnector>();
            services.AddSingleton<IHttpApiConnector>(Connector);
        });
    }
}
