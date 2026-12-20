using FluentAssertions;
using Platform.I2P.Application.Ports;
using Platform.I2P.Domain.Exceptions;
using Platform.I2P.Infrastructure.OpenApi;

namespace Platform.I2P.Api.Tests.ApiConnectors;

public sealed class OpenApiDefinitionParserTests
{
    private readonly OpenApiDefinitionParser _parser = new();
    private readonly ApiConnectorParseLimits _limits = new(1_048_576, 5_000, 64);

    [Fact]
    public void Parses_OpenApi_30_Json_And_Keeps_Original_Text()
    {
        const string content = """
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
                    "summary": "Create work order",
                    "responses": { "201": { "description": "created" } }
                  }
                }
              }
            }
            """;

        var parsed = _parser.Parse("maintenance.openapi.json", content, _limits);

        parsed.Definition.Content.Should().Be(content);
        parsed.Definition.Format.Should().Be("json");
        parsed.Definition.OpenApiVersion.Should().Be("3.0.3");
        parsed.Operations.Should().HaveCount(2);
        parsed.Operations.Should().Contain(o =>
            o.Method == "GET" &&
            o.Path == "/work-orders" &&
            o.OperationId == "listWorkOrders" &&
            o.QueryParameters.Any(p => p.Name == "status" && !p.Required));
        parsed.Operations.Should().Contain(o => o.Method == "POST" && o.Path == "/work-orders");
        parsed.Operations.Should().NotContain(o => o.Path.Contains("status", StringComparison.OrdinalIgnoreCase) && o.Method == "QUERY");
    }

    [Fact]
    public void Parses_OpenApi_31_Yaml_With_Path_And_Operation_Query_Parameters()
    {
        const string content = """
            openapi: 3.1.0
            info:
              title: Maintenance
              version: 1.0.0
            paths:
              /work-orders:
                parameters:
                  - name: plant
                    in: query
                    required: true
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

        var parsed = _parser.Parse("maintenance.openapi.yaml", content, _limits);

        parsed.Definition.Format.Should().Be("yaml");
        parsed.Definition.OpenApiVersion.Should().Be("3.1.0");
        parsed.Definition.Content.Should().Be(content);
        parsed.Operations.Should().HaveCount(2);

        var get = parsed.Operations.Single(o => o.Method == "GET");
        get.QueryParameters.Select(p => p.Name).Should().BeEquivalentTo("plant", "status");
        get.QueryParameters.Single(p => p.Name == "plant").Required.Should().BeTrue();

        var post = parsed.Operations.Single(o => o.Method == "POST");
        post.QueryParameters.Select(p => p.Name).Should().Contain("plant");
        post.QueryParameters.Should().NotContain(p => p.Name == "status");
    }

    [Fact]
    public void Rejects_Unsupported_OpenApi_Version()
    {
        const string content = """
            {
              "openapi": "2.0",
              "info": { "title": "Legacy", "version": "1.0.0" },
              "paths": {}
            }
            """;

        var act = () => _parser.Parse("legacy.json", content, _limits);
        act.Should().Throw<InvalidOpenApiDefinitionException>()
            .WithMessage("*Unsupported OpenAPI version*");
    }

    [Fact]
    public void Rejects_External_References_Without_Outbound_Calls()
    {
        const string content = """
            {
              "openapi": "3.0.3",
              "info": { "title": "External", "version": "1.0.0" },
              "paths": {
                "/items": {
                  "get": {
                    "parameters": [
                      { "$ref": "https://example.com/schemas/param.json" }
                    ],
                    "responses": { "200": { "description": "ok" } }
                  }
                }
              }
            }
            """;

        var act = () => _parser.Parse("external.json", content, _limits);
        act.Should().Throw<InvalidOpenApiDefinitionException>()
            .WithMessage("*External*$ref*");
    }

    [Fact]
    public void Rejects_Oversized_Content()
    {
        var limits = new ApiConnectorParseLimits(32, 100, 16);
        var content = """{"openapi":"3.0.3","info":{"title":"x","version":"1"},"paths":{}}""";
        content += new string(' ', 64);

        var act = () => _parser.Parse("big.json", content, limits);
        act.Should().Throw<InvalidOpenApiDefinitionException>()
            .WithMessage("*upload limit*");
    }

    [Fact]
    public void Resolves_In_Document_Parameter_References()
    {
        const string content = """
            {
              "openapi": "3.0.3",
              "info": { "title": "Refs", "version": "1.0.0" },
              "paths": {
                "/items": {
                  "get": {
                    "parameters": [
                      { "$ref": "#/components/parameters/Status" }
                    ],
                    "responses": { "200": { "description": "ok" } }
                  }
                }
              },
              "components": {
                "parameters": {
                  "Status": {
                    "name": "status",
                    "in": "query",
                    "required": false
                  }
                }
              }
            }
            """;

        var parsed = _parser.Parse("refs.json", content, _limits);
        parsed.Operations.Single().QueryParameters.Should().ContainSingle(p => p.Name == "status");
    }
}
