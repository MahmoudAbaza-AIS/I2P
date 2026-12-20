using Platform.I2P.Domain.ValueObjects;

namespace Platform.I2P.Application.Ports;

/// <summary>
/// Parses an uploaded OpenAPI document into a stored definition + operation inventory.
/// Implementations must not fetch external URLs or read local files for $ref resolution.
/// </summary>
public interface IOpenApiDefinitionParser
{
    ParsedOpenApiDefinition Parse(string fileName, string content, ApiConnectorParseLimits limits);
}

public sealed record ApiConnectorParseLimits(
    int MaxContentBytes,
    int MaxOperations,
    int MaxParserDepth);

public sealed record ParsedOpenApiDefinition(
    OpenApiDefinition Definition,
    IReadOnlyList<ApiOperation> Operations);
