using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Platform.I2P.Application.Ports;
using Platform.I2P.Domain.Exceptions;
using Platform.I2P.Domain.ValueObjects;
using YamlDotNet.Core;
using YamlDotNet.Serialization;

namespace Platform.I2P.Infrastructure.OpenApi;

/// <summary>
/// Parses OpenAPI 3.0 / 3.1 JSON or YAML into a stored definition + operation inventory.
/// Resolves only in-document references for parameters; rejects external $ref targets.
/// Never fetches URLs or reads local files.
/// </summary>
public sealed class OpenApiDefinitionParser : IOpenApiDefinitionParser
{
    private static readonly Regex ExternalRefRegex = new(
        """["']?\s*\$ref\s*["']?\s*:\s*["']((https?|file):|/[A-Za-z]:|\\\\)""",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly HashSet<string> HttpMethods = new(StringComparer.OrdinalIgnoreCase)
    {
        "get", "put", "post", "delete", "options", "head", "patch", "trace"
    };

    public ParsedOpenApiDefinition Parse(string fileName, string content, ApiConnectorParseLimits limits)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(fileName);
        ArgumentException.ThrowIfNullOrWhiteSpace(content);
        ArgumentNullException.ThrowIfNull(limits);

        var byteCount = Encoding.UTF8.GetByteCount(content);
        if (byteCount > limits.MaxContentBytes)
        {
            throw new InvalidOpenApiDefinitionException(
                $"OpenAPI definition exceeds the {limits.MaxContentBytes}-byte upload limit.");
        }

        RejectExternalReferences(content);

        var format = DetectFormat(fileName, content);
        using var document = ParseToJsonDocument(content, format, limits.MaxParserDepth);

        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object)
        {
            throw new InvalidOpenApiDefinitionException("OpenAPI root must be an object.");
        }

        if (!root.TryGetProperty("openapi", out var openApiVersionElement) ||
            openApiVersionElement.ValueKind != JsonValueKind.String)
        {
            throw new InvalidOpenApiDefinitionException(
                "Document must declare an 'openapi' version field (OpenAPI 3.0 or 3.1).");
        }

        var openApiVersion = openApiVersionElement.GetString() ?? string.Empty;
        if (!IsSupportedOpenApiVersion(openApiVersion))
        {
            throw new InvalidOpenApiDefinitionException(
                $"Unsupported OpenAPI version '{openApiVersion}'. Only 3.0.x and 3.1.x are accepted.");
        }

        if (!root.TryGetProperty("paths", out var pathsElement) ||
            pathsElement.ValueKind != JsonValueKind.Object)
        {
            throw new InvalidOpenApiDefinitionException("OpenAPI document must contain a 'paths' object.");
        }

        var components = root.TryGetProperty("components", out var componentsElement) &&
                         componentsElement.ValueKind == JsonValueKind.Object
            ? componentsElement
            : (JsonElement?)null;

        var operations = new List<ApiOperation>();
        foreach (var pathProperty in pathsElement.EnumerateObject())
        {
            var path = pathProperty.Name;
            if (pathProperty.Value.ValueKind != JsonValueKind.Object)
            {
                continue;
            }

            var pathLevelQuery = ExtractQueryParameters(
                pathProperty.Value,
                components,
                limits.MaxParserDepth,
                depth: 0);

            foreach (var methodProperty in pathProperty.Value.EnumerateObject())
            {
                if (!HttpMethods.Contains(methodProperty.Name))
                {
                    continue;
                }

                if (methodProperty.Value.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }

                var operationQuery = ExtractQueryParameters(
                    methodProperty.Value,
                    components,
                    limits.MaxParserDepth,
                    depth: 0);

                var mergedQuery = MergeQueryParameters(pathLevelQuery, operationQuery);

                string? operationId = null;
                if (methodProperty.Value.TryGetProperty("operationId", out var operationIdElement) &&
                    operationIdElement.ValueKind == JsonValueKind.String)
                {
                    operationId = operationIdElement.GetString();
                }

                string? summary = null;
                if (methodProperty.Value.TryGetProperty("summary", out var summaryElement) &&
                    summaryElement.ValueKind == JsonValueKind.String)
                {
                    summary = summaryElement.GetString();
                }

                operations.Add(new ApiOperation(
                    methodProperty.Name,
                    path,
                    operationId,
                    summary,
                    mergedQuery));

                if (operations.Count > limits.MaxOperations)
                {
                    throw new InvalidOpenApiDefinitionException(
                        $"Derived operation inventory exceeds the limit of {limits.MaxOperations} operations.");
                }
            }
        }

        var definition = new OpenApiDefinition(fileName, format, openApiVersion, content);
        return new ParsedOpenApiDefinition(definition, operations);
    }

    private static void RejectExternalReferences(string content)
    {
        // Explicit scan so we never attempt network/file resolution during parse.
        if (ExternalRefRegex.IsMatch(content))
        {
            throw new InvalidOpenApiDefinitionException(
                "External $ref targets are not allowed. Only in-document references (starting with '#/') are supported.");
        }

        // Catch JSON/YAML "$ref": "https://..." / "file:..." / absolute paths.
        foreach (Match match in Regex.Matches(
                     content,
                     """["']\$ref["']\s*:\s*["']([^"']+)["']""",
                     RegexOptions.IgnoreCase))
        {
            var target = match.Groups[1].Value.Trim();
            if (string.IsNullOrEmpty(target))
            {
                continue;
            }

            if (target.StartsWith("#/", StringComparison.Ordinal))
            {
                continue;
            }

            throw new InvalidOpenApiDefinitionException(
                $"External or unsupported $ref '{target}' is not allowed. Only in-document references (starting with '#/') are supported.");
        }
    }

    private static string DetectFormat(string fileName, string content)
    {
        var extension = Path.GetExtension(fileName).ToLowerInvariant();
        if (extension is ".yaml" or ".yml")
        {
            return "yaml";
        }

        if (extension is ".json")
        {
            return "json";
        }

        var trimmed = content.TrimStart();
        if (trimmed.StartsWith('{') || trimmed.StartsWith('['))
        {
            return "json";
        }

        return "yaml";
    }

    private static JsonDocument ParseToJsonDocument(string content, string format, int maxDepth)
    {
        try
        {
            if (format == "json")
            {
                var options = new JsonDocumentOptions
                {
                    CommentHandling = JsonCommentHandling.Skip,
                    AllowTrailingCommas = false,
                    MaxDepth = Math.Max(1, maxDepth)
                };
                return JsonDocument.Parse(content, options);
            }

            object? yamlObject;
            try
            {
                var deserializer = new DeserializerBuilder()
                    .IgnoreUnmatchedProperties()
                    .Build();
                yamlObject = deserializer.Deserialize<object>(content);
            }
            catch (YamlException ex)
            {
                throw new InvalidOpenApiDefinitionException(
                    "YAML OpenAPI definition is malformed.",
                    ex);
            }

            if (yamlObject is null)
            {
                throw new InvalidOpenApiDefinitionException("YAML OpenAPI definition is empty.");
            }

            // Round-trip through JSON-compatible YAML serialization so inventory uses one model.
            var yamlToJson = new SerializerBuilder()
                .JsonCompatible()
                .Build();
            var json = yamlToJson.Serialize(yamlObject);
            var jsonOptions = new JsonDocumentOptions
            {
                MaxDepth = Math.Max(1, maxDepth)
            };
            return JsonDocument.Parse(json, jsonOptions);
        }
        catch (InvalidOpenApiDefinitionException)
        {
            throw;
        }
        catch (JsonException ex)
        {
            throw new InvalidOpenApiDefinitionException(
                "OpenAPI definition is malformed JSON or exceeds the configured parser depth.",
                ex);
        }
    }

    private static bool IsSupportedOpenApiVersion(string version)
    {
        if (string.IsNullOrWhiteSpace(version))
        {
            return false;
        }

        // Accept 3.0, 3.0.x, 3.1, 3.1.x — reject 2.0 / 3.2+ / anything else.
        if (!System.Version.TryParse(NormalizeVersion(version), out var parsed))
        {
            return version.StartsWith("3.0", StringComparison.Ordinal) ||
                   version.StartsWith("3.1", StringComparison.Ordinal);
        }

        return parsed.Major == 3 && parsed.Minor is 0 or 1;
    }

    private static string NormalizeVersion(string version)
    {
        var parts = version.Split('.', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (parts.Length == 1)
        {
            return $"{parts[0]}.0";
        }

        if (parts.Length == 2)
        {
            return $"{parts[0]}.{parts[1]}";
        }

        return $"{parts[0]}.{parts[1]}.{parts[2]}";
    }

    private static List<ApiQueryParameter> ExtractQueryParameters(
        JsonElement container,
        JsonElement? components,
        int maxDepth,
        int depth)
    {
        if (depth > maxDepth)
        {
            throw new InvalidOpenApiDefinitionException(
                "OpenAPI parameter reference resolution exceeded the configured depth limit.");
        }

        var results = new List<ApiQueryParameter>();
        if (!container.TryGetProperty("parameters", out var parameters) ||
            parameters.ValueKind != JsonValueKind.Array)
        {
            return results;
        }

        foreach (var parameter in parameters.EnumerateArray())
        {
            var resolved = ResolveParameter(parameter, components, maxDepth, depth);
            if (resolved is null)
            {
                continue;
            }

            if (!resolved.Value.TryGetProperty("in", out var inElement) ||
                !string.Equals(inElement.GetString(), "query", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (!resolved.Value.TryGetProperty("name", out var nameElement) ||
                nameElement.ValueKind != JsonValueKind.String)
            {
                continue;
            }

            var name = nameElement.GetString();
            if (string.IsNullOrWhiteSpace(name))
            {
                continue;
            }

            var required = IsJsonTruthy(resolved.Value, "required");
            results.Add(new ApiQueryParameter(name, required));
        }

        return results;
    }

    private static JsonElement? ResolveParameter(
        JsonElement parameter,
        JsonElement? components,
        int maxDepth,
        int depth)
    {
        if (parameter.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        if (!parameter.TryGetProperty("$ref", out var refElement))
        {
            return parameter;
        }

        var reference = refElement.GetString();
        if (string.IsNullOrWhiteSpace(reference))
        {
            throw new InvalidOpenApiDefinitionException("Parameter $ref cannot be empty.");
        }

        if (!reference.StartsWith("#/", StringComparison.Ordinal))
        {
            throw new InvalidOpenApiDefinitionException(
                $"External or unsupported $ref '{reference}' is not allowed.");
        }

        // Only resolve #/components/parameters/{name}
        const string prefix = "#/components/parameters/";
        if (!reference.StartsWith(prefix, StringComparison.Ordinal))
        {
            throw new InvalidOpenApiDefinitionException(
                $"Unsupported parameter $ref '{reference}'. Only '#/components/parameters/{{name}}' is resolved.");
        }

        if (components is null ||
            !components.Value.TryGetProperty("parameters", out var parameters) ||
            parameters.ValueKind != JsonValueKind.Object)
        {
            throw new InvalidOpenApiDefinitionException(
                $"Could not resolve parameter $ref '{reference}' — components.parameters is missing.");
        }

        var name = reference[prefix.Length..];
        if (!parameters.TryGetProperty(name, out var target))
        {
            throw new InvalidOpenApiDefinitionException(
                $"Could not resolve parameter $ref '{reference}'.");
        }

        // Nested $ref
        return ResolveParameter(target, components, maxDepth, depth + 1);
    }

    private static bool IsJsonTruthy(JsonElement element, string propertyName)
    {
        if (!element.TryGetProperty(propertyName, out var value))
        {
            return false;
        }

        return value.ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            JsonValueKind.String => bool.TryParse(value.GetString(), out var parsed) && parsed,
            JsonValueKind.Number => value.TryGetInt64(out var number) && number != 0,
            _ => false
        };
    }

    private static IReadOnlyList<ApiQueryParameter> MergeQueryParameters(
        IReadOnlyList<ApiQueryParameter> pathLevel,
        IReadOnlyList<ApiQueryParameter> operationLevel)
    {
        var map = new Dictionary<string, ApiQueryParameter>(StringComparer.OrdinalIgnoreCase);
        foreach (var parameter in pathLevel)
        {
            map[parameter.Name] = parameter;
        }

        foreach (var parameter in operationLevel)
        {
            // Operation-level overrides path-level for the same name.
            map[parameter.Name] = parameter;
        }

        return map.Values.OrderBy(p => p.Name, StringComparer.OrdinalIgnoreCase).ToList();
    }
}
