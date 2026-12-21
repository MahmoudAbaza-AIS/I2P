using System.Text;
using System.Text.Json;
using System.Xml;
using System.Xml.Linq;
using YamlDotNet.Serialization;

namespace Platform.I2P.Infrastructure.Connectors;

/// <summary>
/// Produces a comparable form of a connector definition so formatting differences
/// do not hide a definition that is already stored.
/// </summary>
internal static class ConnectorDefinitionFingerprint
{
    public static string Create(string? content, string? format = null)
    {
        var text = (content ?? string.Empty).Trim().TrimStart('\uFEFF').Trim();
        if (text.Length == 0)
        {
            return string.Empty;
        }

        var normalizedFormat = format?.Trim().ToLowerInvariant();
        var trimmed = text.TrimStart();

        if (normalizedFormat == "xml" || trimmed.StartsWith('<'))
        {
            var xml = TryCanonicalXml(text);
            if (xml is not null)
            {
                return "xml:" + xml;
            }
        }

        if (normalizedFormat == "json" || trimmed.StartsWith('{') || trimmed.StartsWith('['))
        {
            var json = TryCanonicalJson(text);
            if (json is not null)
            {
                return "json:" + json;
            }
        }

        if (normalizedFormat is null or "yaml" or "yml" or "json")
        {
            var yaml = TryCanonicalYaml(text);
            if (yaml is not null)
            {
                return "json:" + yaml;
            }
        }

        return "text:" + text.Replace("\r\n", "\n").Replace('\r', '\n');
    }

    private static string? TryCanonicalJson(string text)
    {
        try
        {
            using var document = JsonDocument.Parse(text, new JsonDocumentOptions
            {
                AllowTrailingCommas = true,
                CommentHandling = JsonCommentHandling.Skip
            });
            return WriteCanonical(document.RootElement);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string? TryCanonicalYaml(string text)
    {
        try
        {
            var yamlObject = new DeserializerBuilder()
                .IgnoreUnmatchedProperties()
                .Build()
                .Deserialize<object>(text);
            if (yamlObject is null)
            {
                return null;
            }

            var json = new SerializerBuilder()
                .JsonCompatible()
                .Build()
                .Serialize(yamlObject);
            return TryCanonicalJson(json);
        }
        catch (Exception ex) when (ex is YamlDotNet.Core.YamlException or JsonException or InvalidOperationException)
        {
            return null;
        }
    }

    private static string WriteCanonical(JsonElement element)
    {
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream))
        {
            WriteElement(writer, element);
        }

        return Encoding.UTF8.GetString(stream.ToArray());
    }

    private static void WriteElement(Utf8JsonWriter writer, JsonElement element)
    {
        switch (element.ValueKind)
        {
            case JsonValueKind.Object:
                writer.WriteStartObject();
                foreach (var property in element.EnumerateObject()
                             .Select((property, index) => (property, index))
                             .OrderBy(item => item.property.Name, StringComparer.Ordinal)
                             .ThenBy(item => item.index)
                             .Select(item => item.property))
                {
                    writer.WritePropertyName(property.Name);
                    WriteElement(writer, property.Value);
                }
                writer.WriteEndObject();
                break;
            case JsonValueKind.Array:
                writer.WriteStartArray();
                foreach (var item in element.EnumerateArray())
                {
                    WriteElement(writer, item);
                }
                writer.WriteEndArray();
                break;
            case JsonValueKind.String:
                writer.WriteStringValue(element.GetString());
                break;
            case JsonValueKind.Number:
                writer.WriteRawValue(element.GetRawText(), skipInputValidation: true);
                break;
            case JsonValueKind.True:
                writer.WriteBooleanValue(true);
                break;
            case JsonValueKind.False:
                writer.WriteBooleanValue(false);
                break;
            default:
                writer.WriteNullValue();
                break;
        }
    }

    private static string? TryCanonicalXml(string text)
    {
        try
        {
            var settings = new XmlReaderSettings
            {
                DtdProcessing = DtdProcessing.Prohibit,
                XmlResolver = null,
                MaxCharactersFromEntities = 0
            };
            using var reader = XmlReader.Create(new StringReader(text), settings);
            var document = XDocument.Load(reader, LoadOptions.PreserveWhitespace);
            if (document.Root is null)
            {
                return null;
            }

            NormalizeXml(document.Root);
            return document.Root.ToString(SaveOptions.DisableFormatting);
        }
        catch (XmlException)
        {
            return null;
        }
    }

    private static void NormalizeXml(XElement element)
    {
        var attributes = element.Attributes()
            .OrderBy(attribute => attribute.Name.NamespaceName, StringComparer.Ordinal)
            .ThenBy(attribute => attribute.Name.LocalName, StringComparer.Ordinal)
            .ToList();
        element.RemoveAttributes();
        foreach (var attribute in attributes)
        {
            element.Add(attribute);
        }

        var hasElementChildren = element.Elements().Any();
        if (hasElementChildren)
        {
            element.Nodes()
                .OfType<XText>()
                .Where(node => string.IsNullOrWhiteSpace(node.Value))
                .Remove();
        }

        foreach (var child in element.Elements())
        {
            NormalizeXml(child);
        }
    }
}
