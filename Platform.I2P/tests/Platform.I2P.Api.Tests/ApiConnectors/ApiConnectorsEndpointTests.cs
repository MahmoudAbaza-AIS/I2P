using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Domain.ValueObjects;
using Platform.I2P.Infrastructure.Mongo;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Tests.ApiConnectors;

public sealed class ApiConnectorsEndpointTests : IClassFixture<DevBearerApiFactory>
{
    private readonly DevBearerApiFactory _factory;

    public ApiConnectorsEndpointTests(DevBearerApiFactory factory) => _factory = factory;

    [Fact]
    public async Task Import_Json_And_Yaml_Persist_Operations_Without_Returning_Raw_Content()
    {
        ClearCatalog(_factory);
        var client = AdminClient(_factory);

        var jsonId = await ImportAsync(client, "Maintenance JSON", "maintenance.json", SampleJson30());
        var yamlId = await ImportAsync(client, "Maintenance YAML", "maintenance.yaml", SampleYaml31());

        using var listResponse = await client.GetAsync("/api/v1/platform/connectors/api?page=1&pageSize=50");
        listResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var listJson = await listResponse.Content.ReadAsStringAsync();
        listJson.Should().NotContain("/work-orders");
        listJson.Should().NotContain("listWorkOrders");
        listJson.Should().NotContain("\"content\"");

        var list = JsonSerializer.Deserialize<PagedResultDto<ApiConnectorListItemDto>>(
            listJson,
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
        list.Should().NotBeNull();
        list!.Items.Should().HaveCountGreaterThanOrEqualTo(2);

        using var detailResponse = await client.GetAsync($"/api/v1/platform/connectors/api/{jsonId:D}");
        detailResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var detailJson = await detailResponse.Content.ReadAsStringAsync();
        detailJson.Should().NotContain("\"content\"");
        detailJson.Should().Contain("/work-orders");

        var detail = JsonSerializer.Deserialize<ApiConnectorDetailDto>(
            detailJson,
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
        detail.Should().NotBeNull();
        detail!.Operations.Should().HaveCount(2);
        detail.Operations.Should().Contain(o => o.Method == "GET" && o.Path == "/work-orders");
        detail.Operations.Should().Contain(o => o.Method == "POST" && o.Path == "/work-orders");
        detail.Operations.Single(o => o.Method == "GET")
            .QueryParameters.Should().Contain(p => p.Name == "status");

        var yamlDetail = await client.GetFromJsonAsync<ApiConnectorDetailDto>(
            $"/api/v1/platform/connectors/api/{yamlId:D}");
        yamlDetail!.OpenApiVersion.Should().Be("3.1.0");
        yamlDetail.Format.Should().Be("yaml");
    }

    [Fact]
    public async Task Invalid_And_External_Definitions_Are_Rejected_Without_Persistence()
    {
        ClearCatalog(_factory);
        var client = AdminClient(_factory);

        var before = await client.GetFromJsonAsync<PagedResultDto<ApiConnectorListItemDto>>(
            "/api/v1/platform/connectors/api?page=1&pageSize=50");
        var beforeCount = before!.TotalCount;

        var invalid = await ImportRawAsync(client, "Bad", "bad.json", """{"openapi":"2.0","paths":{}}""");
        invalid.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var external = await ImportRawAsync(client, "External", "ext.json", """
            {
              "openapi": "3.0.3",
              "info": { "title": "x", "version": "1" },
              "paths": {
                "/x": {
                  "get": {
                    "parameters": [ { "$ref": "https://example.com/p.json" } ],
                    "responses": { "200": { "description": "ok" } }
                  }
                }
              }
            }
            """);
        external.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var oversized = new string('a', 1_100_000);
        var big = await ImportRawAsync(client, "Big", "big.json",
            """{"openapi":"3.0.3","info":{"title":"x","version":"1"},"paths":{}}""" + oversized);
        big.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var after = await client.GetFromJsonAsync<PagedResultDto<ApiConnectorListItemDto>>(
            "/api/v1/platform/connectors/api?page=1&pageSize=50");
        after!.TotalCount.Should().Be(beforeCount);
    }

    [Fact]
    public async Task Reader_Can_Browse_But_Cannot_Import_And_Anonymous_Is_Unauthorized()
    {
        await using var readerFactory = DevBearerApiFactory.WithRoles(I2PAuthPolicies.Roles.Reader);
        _ = readerFactory.CreateClient(); // build host
        ClearCatalog(readerFactory);

        var seededId = Guid.NewGuid();
        await SeedCatalogAsync(readerFactory, seededId, "Readable");

        var reader = readerFactory.CreateClient();
        reader.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var list = await reader.GetAsync("/api/v1/platform/connectors/api");
        list.StatusCode.Should().Be(HttpStatusCode.OK);

        var detail = await reader.GetAsync($"/api/v1/platform/connectors/api/{seededId:D}");
        detail.StatusCode.Should().Be(HttpStatusCode.OK);

        var import = await ImportRawAsync(reader, "Nope", "n.json", SampleJson30());
        import.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var anon = _factory.CreateClient();
        var anonResponse = await anon.GetAsync("/api/v1/platform/connectors/api");
        anonResponse.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Unknown_Id_Returns_Standard_Not_Found()
    {
        var client = AdminClient(_factory);
        var response = await client.GetAsync($"/api/v1/platform/connectors/api/{Guid.NewGuid():D}");
        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Successful_Import_Writes_Platform_Audit_Without_File_Contents()
    {
        ClearCatalog(_factory);
        var client = AdminClient(_factory);
        var id = await ImportAsync(client, "Audited", "a.json", SampleJson30());

        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<I2PDbContext>();
        var audit = db.AuditRecords
            .Where(a => a.Action == "ApiConnectorImported" && a.Target == id.ToString("D"))
            .OrderByDescending(a => a.CreatedAtUtc)
            .FirstOrDefault();

        audit.Should().NotBeNull();
        audit!.Actor.Should().NotBeNullOrWhiteSpace();
        audit.Details.Should().NotContain("work-orders");
        audit.Details.Should().NotContain("listWorkOrders");
        audit.CorrelationId.Should().NotBeNullOrWhiteSpace();
    }

    private static HttpClient AdminClient(DevBearerApiFactory factory)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);
        return client;
    }

    private static void ClearCatalog(DevBearerApiFactory factory)
    {
        using var scope = factory.Services.CreateScope();
        var repo = scope.ServiceProvider.GetService<InMemoryApiConnectorRepository>();
        repo?.Clear();
    }

    private static async Task SeedCatalogAsync(DevBearerApiFactory factory, Guid id, string label)
    {
        using var scope = factory.Services.CreateScope();
        var repo = scope.ServiceProvider.GetRequiredService<InMemoryApiConnectorRepository>();
        var connector = ApiConnector.Create(
            label,
            new OpenApiDefinition("seed.json", "json", "3.0.3", """{"openapi":"3.0.3","paths":{}}"""),
            [new ApiOperation("GET", "/seed", null, "Seed")],
            "test-seed",
            id);
        await repo.InsertAsync(connector);
    }

    private static async Task<Guid> ImportAsync(HttpClient client, string label, string fileName, string content)
    {
        var response = await ImportRawAsync(client, label, fileName, content);
        response.StatusCode.Should().Be(HttpStatusCode.Created);
        response.Headers.Location.Should().NotBeNull();
        var body = await response.Content.ReadFromJsonAsync<ImportApiConnectorResultDto>();
        body.Should().NotBeNull();
        return body!.Id;
    }

    private static async Task<HttpResponseMessage> ImportRawAsync(
        HttpClient client,
        string label,
        string fileName,
        string content)
    {
        using var form = new MultipartFormDataContent();
        form.Add(new StringContent(label), "label");
        var fileContent = new ByteArrayContent(Encoding.UTF8.GetBytes(content));
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        form.Add(fileContent, "file", fileName);
        return await client.PostAsync("/api/v1/platform/connectors/api", form);
    }

    private static string SampleJson30() => """
        {
          "openapi": "3.0.3",
          "info": { "title": "Maintenance", "version": "1.0.0" },
          "paths": {
            "/work-orders": {
              "get": {
                "operationId": "listWorkOrders",
                "summary": "List work orders",
                "parameters": [
                  { "name": "status", "in": "query", "required": false }
                ],
                "responses": { "200": { "description": "ok" } }
              },
              "post": {
                "summary": "Create",
                "responses": { "201": { "description": "created" } }
              }
            }
          }
        }
        """;

    private static string SampleYaml31() => """
        openapi: 3.1.0
        info:
          title: Maintenance
          version: 1.0.0
        paths:
          /work-orders:
            get:
              operationId: listWorkOrders
              parameters:
                - name: status
                  in: query
                  required: false
              responses:
                "200":
                  description: ok
            post:
              responses:
                "201":
                  description: created
        """;
}
