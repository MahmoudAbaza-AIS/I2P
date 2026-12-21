using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Platform.I2P.Contracts.Dtos;
using Platform.I2P.Infrastructure.Mongo;

namespace Platform.I2P.Api.Tests.ApiConnectors;

public sealed class DuplicateConnectorTests : IClassFixture<DevBearerApiFactory>
{
    private readonly DevBearerApiFactory _factory;

    public DuplicateConnectorTests(DevBearerApiFactory factory) => _factory = factory;

    [Fact]
    public async Task Uploading_Platform_I2P_Definition_Twice_Rejects_The_Second_Upload()
    {
        ClearCatalog();
        var client = AdminClient();
        var content = await File.ReadAllTextAsync(FindOpenApiFile());

        var first = await ImportAsync(client, "Platform I2P", "platform-i2p.v1.json", content);
        first.StatusCode.Should().Be(HttpStatusCode.Created);

        var second = await ImportAsync(client, "Platform I2P copy", "renamed.json", content);
        second.StatusCode.Should().Be(HttpStatusCode.Conflict);
        var body = await second.Content.ReadAsStringAsync();
        body.Should().Contain("Such API definition already exists.");

        var reformatted = JsonSerializer.Serialize(
            JsonSerializer.Deserialize<JsonElement>(content),
            new JsonSerializerOptions { WriteIndented = false });
        var third = await ImportAsync(client, "Reformatted", "platform-i2p.v1.json", reformatted);
        third.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await third.Content.ReadAsStringAsync()).Should().Contain("Such API definition already exists.");

        var list = await client.GetFromJsonAsync<PagedResultDto<ApiConnectorListItemDto>>(
            "/api/v1/platform/connectors/api?page=1&pageSize=50");
        list!.TotalCount.Should().Be(1);
    }

    [Fact]
    public async Task Configuring_The_Same_Rest_Or_Soap_Definition_Twice_Is_Rejected()
    {
        var client = AdminClient();
        var suffix = Guid.NewGuid().ToString("N")[..8];

        var restParameters = $$"""{"baseUrl":"https://rest-{{suffix}}.example.com","healthPath":"/health"}""";
        var restFirst = await CreateConfiguredAsync(client, $"rest-{suffix}-a", "REST first", "rest", restParameters, "json");
        restFirst.StatusCode.Should().Be(HttpStatusCode.Created);

        var restSecond = await CreateConfiguredAsync(
            client,
            $"rest-{suffix}-b",
            "REST second",
            "rest",
            $$"""{ "healthPath": "/health", "baseUrl": "https://rest-{{suffix}}.example.com" }""",
            "json");
        restSecond.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await restSecond.Content.ReadAsStringAsync()).Should().Contain("Such connector already exists.");

        var soapParameters = $"<soap:Envelope xmlns:soap=\"http://schemas.xmlsoap.org/soap/envelope/\"><soap:Body><endpoint>https://soap-{suffix}.example.com/service</endpoint></soap:Body></soap:Envelope>";
        var soapFirst = await CreateConfiguredAsync(client, $"soap-{suffix}-a", "SOAP first", "soap", soapParameters, "xml");
        soapFirst.StatusCode.Should().Be(HttpStatusCode.Created);

        var soapSecond = await CreateConfiguredAsync(
            client,
            $"soap-{suffix}-b",
            "SOAP second",
            "soap",
            soapParameters.Replace("><", ">\n  <"),
            "xml");
        soapSecond.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await soapSecond.Content.ReadAsStringAsync()).Should().Contain("Such connector already exists.");
    }

    [Fact]
    public async Task Creating_The_Same_Http_Api_Connector_Twice_Is_Rejected()
    {
        var client = AdminClient();
        var suffix = Guid.NewGuid().ToString("N")[..8];
        var request = new CreateHttpApiConnectorDraftRequest(
            $"HTTP {suffix}",
            "Manual",
            null,
            "GET",
            "/items",
            $"https://http-{suffix}.example.com/items",
            [],
            "None",
            null,
            null,
            null,
            "PublicHttps",
            null);

        var first = await client.PostAsJsonAsync("/api/v1/platform/connectors/http-api-instances", request);
        first.StatusCode.Should().Be(HttpStatusCode.Created);

        var second = await client.PostAsJsonAsync(
            "/api/v1/platform/connectors/http-api-instances",
            request with { Name = $"HTTP {suffix} copy" });
        second.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await second.Content.ReadAsStringAsync()).Should().Contain("Such connector already exists.");
    }

    private HttpClient AdminClient()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);
        return client;
    }

    private void ClearCatalog()
    {
        using var scope = _factory.Services.CreateScope();
        scope.ServiceProvider.GetService<InMemoryApiConnectorRepository>()?.Clear();
    }

    private static Task<HttpResponseMessage> CreateConfiguredAsync(
        HttpClient client,
        string instanceId,
        string label,
        string type,
        string parameters,
        string format) =>
        client.PostAsJsonAsync(
            "/api/v1/platform/connectors/instances",
            new CreateConfiguredConnectorRequest(instanceId, label, type, parameters, format));

    private static async Task<HttpResponseMessage> ImportAsync(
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

    private static string FindOpenApiFile([System.Runtime.CompilerServices.CallerFilePath] string sourceFile = "")
    {
        foreach (var start in new[] { Path.GetDirectoryName(sourceFile) ?? string.Empty, AppContext.BaseDirectory, Directory.GetCurrentDirectory() })
        {
            if (string.IsNullOrEmpty(start))
            {
                continue;
            }

            var dir = new DirectoryInfo(start);
            while (dir is not null)
            {
                var candidate = Path.Combine(dir.FullName, "Platform.UI", "openapi", "platform-i2p.v1.json");
                if (File.Exists(candidate))
                {
                    return candidate;
                }

                dir = dir.Parent;
            }
        }

        throw new FileNotFoundException("Could not find Platform.UI/openapi/platform-i2p.v1.json.");
    }
}
