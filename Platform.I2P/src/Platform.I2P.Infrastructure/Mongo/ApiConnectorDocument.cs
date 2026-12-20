using MongoDB.Bson;
using MongoDB.Bson.Serialization.Attributes;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Domain.ValueObjects;

namespace Platform.I2P.Infrastructure.Mongo;

internal sealed class ApiConnectorDocument
{
    [BsonId]
    [BsonRepresentation(BsonType.String)]
    public Guid Id { get; set; }

    public string Label { get; set; } = string.Empty;

    public ApiConnectorDefinitionDocument Definition { get; set; } = new();

    public List<ApiConnectorOperationDocument> Operations { get; set; } = [];

    public DateTime CreatedAtUtc { get; set; }

    public string CreatedBy { get; set; } = string.Empty;

    public static ApiConnectorDocument FromDomain(ApiConnector connector) => new()
    {
        Id = connector.Id,
        Label = connector.Label,
        Definition = new ApiConnectorDefinitionDocument
        {
            FileName = connector.Definition.FileName,
            Format = connector.Definition.Format,
            OpenApiVersion = connector.Definition.OpenApiVersion,
            Content = connector.Definition.Content
        },
        Operations = connector.Operations.Select(o => new ApiConnectorOperationDocument
        {
            Method = o.Method,
            Path = o.Path,
            OperationId = o.OperationId,
            Summary = o.Summary,
            QueryParameters = o.QueryParameters.Select(p => new ApiConnectorQueryParameterDocument
            {
                Name = p.Name,
                Required = p.Required
            }).ToList()
        }).ToList(),
        CreatedAtUtc = connector.CreatedAtUtc.UtcDateTime,
        CreatedBy = connector.CreatedBy
    };

    public ApiConnector ToDomain()
    {
        var definition = new OpenApiDefinition(
            Definition.FileName,
            Definition.Format,
            Definition.OpenApiVersion,
            Definition.Content);

        var operations = Operations.Select(o => new ApiOperation(
            o.Method,
            o.Path,
            o.OperationId,
            o.Summary,
            o.QueryParameters.Select(p => new ApiQueryParameter(p.Name, p.Required)).ToList())).ToList();

        return ApiConnector.Create(
            Label,
            definition,
            operations,
            CreatedBy,
            Id,
            new DateTimeOffset(DateTime.SpecifyKind(CreatedAtUtc, DateTimeKind.Utc)));
    }
}

internal sealed class ApiConnectorDefinitionDocument
{
    public string FileName { get; set; } = string.Empty;
    public string Format { get; set; } = string.Empty;
    public string OpenApiVersion { get; set; } = string.Empty;
    public string Content { get; set; } = string.Empty;
}

internal sealed class ApiConnectorOperationDocument
{
    public string Method { get; set; } = string.Empty;
    public string Path { get; set; } = string.Empty;
    public string? OperationId { get; set; }
    public string? Summary { get; set; }
    public List<ApiConnectorQueryParameterDocument> QueryParameters { get; set; } = [];
}

internal sealed class ApiConnectorQueryParameterDocument
{
    public string Name { get; set; } = string.Empty;
    public bool Required { get; set; }
}
