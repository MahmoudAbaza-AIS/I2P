using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Platform.I2P.Application.Connectors;

/// <summary>Masks credential-like values before parameter documents are returned to clients.</summary>
public static partial class ConnectorParameterRedaction
{
    private const string Mask = "********";

    public static string Redact(string content, string format)
    {
        if (string.IsNullOrWhiteSpace(content))
        {
            return content;
        }

        if (string.Equals(format, "json", StringComparison.OrdinalIgnoreCase))
        {
            try
            {
                var node = JsonNode.Parse(content);
                if (node is not null)
                {
                    RedactNode(node);
                    return node.ToJsonString(new JsonSerializerOptions { WriteIndented = true });
                }
            }
            catch (JsonException)
            {
                // Fall through to text redaction.
            }
        }

        return SensitiveText().Replace(content, match => match.Groups[1].Value + Mask + match.Groups[3].Value);
    }

    private static void RedactNode(JsonNode node)
    {
        switch (node)
        {
            case JsonObject obj:
                foreach (var key in obj.Select(p => p.Key).ToList())
                {
                    if (IsSensitive(key))
                    {
                        obj[key] = Mask;
                    }
                    else if (obj[key] is { } child)
                    {
                        RedactNode(child);
                    }
                }
                break;
            case JsonArray array:
                foreach (var item in array)
                {
                    if (item is not null)
                    {
                        RedactNode(item);
                    }
                }
                break;
        }
    }

    private static bool IsSensitive(string key) =>
        key.Contains("password", StringComparison.OrdinalIgnoreCase)
        || key.Contains("secret", StringComparison.OrdinalIgnoreCase)
        || key.Contains("token", StringComparison.OrdinalIgnoreCase)
        || key.Contains("connectionstring", StringComparison.OrdinalIgnoreCase)
        || key.Contains("apikey", StringComparison.OrdinalIgnoreCase)
        || key.Contains("api_key", StringComparison.OrdinalIgnoreCase)
        || key.Contains("authorization", StringComparison.OrdinalIgnoreCase);

    [GeneratedRegex(
        @"(<(?:[\w.-]+:)?(?:password|secret|token|apiKey)\b[^>]*>)([^<]*)(</)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex SensitiveText();
}
