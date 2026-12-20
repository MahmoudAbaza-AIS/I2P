using System.Text.Json;
using System.Text.Json.Serialization;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Domain.ValueObjects;

public sealed class HttpApiQueryParameterConfig
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) }
    };

    public string Name { get; }
    public HttpApiQueryValueSource ValueSource { get; }
    public string ValueOrSecretRef { get; }
    public bool Required { get; }

    public HttpApiQueryParameterConfig(
        string name,
        HttpApiQueryValueSource valueSource,
        string valueOrSecretRef,
        bool required = false)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            throw new ArgumentException("Query parameter name is required.", nameof(name));
        }

        if (string.IsNullOrWhiteSpace(valueOrSecretRef))
        {
            throw new ArgumentException("Query parameter value or secret reference is required.", nameof(valueOrSecretRef));
        }

        Name = name.Trim();
        ValueSource = valueSource;
        ValueOrSecretRef = valueOrSecretRef.Trim();
        Required = required;
    }

    public static string ToJson(IReadOnlyList<HttpApiQueryParameterConfig> parameters) =>
        JsonSerializer.Serialize(
            parameters.Select(p => new Dto(p.Name, p.ValueSource, p.ValueOrSecretRef, p.Required)).ToArray(),
            JsonOptions);

    public static IReadOnlyList<HttpApiQueryParameterConfig> ParseJson(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return Array.Empty<HttpApiQueryParameterConfig>();
        }

        var dtos = JsonSerializer.Deserialize<Dto[]>(json, JsonOptions) ?? Array.Empty<Dto>();
        return dtos
            .Select(d => new HttpApiQueryParameterConfig(d.Name, d.ValueSource, d.ValueOrSecretRef, d.Required))
            .ToList();
    }

    private sealed record Dto(
        string Name,
        HttpApiQueryValueSource ValueSource,
        string ValueOrSecretRef,
        bool Required);
}
