namespace Platform.I2P.Domain.ValueObjects;

/// <summary>
/// Stored original OpenAPI file metadata and content (catalog only — not executed).
/// </summary>
public sealed class OpenApiDefinition
{
    public string FileName { get; }
    public string Format { get; }
    public string OpenApiVersion { get; }
    public string Content { get; }

    public OpenApiDefinition(string fileName, string format, string openApiVersion, string content)
    {
        if (string.IsNullOrWhiteSpace(fileName))
        {
            throw new ArgumentException("File name is required.", nameof(fileName));
        }

        if (string.IsNullOrWhiteSpace(format))
        {
            throw new ArgumentException("Format is required.", nameof(format));
        }

        var normalizedFormat = format.Trim().ToLowerInvariant();
        if (normalizedFormat is not ("json" or "yaml"))
        {
            throw new ArgumentException("Format must be 'json' or 'yaml'.", nameof(format));
        }

        if (string.IsNullOrWhiteSpace(openApiVersion))
        {
            throw new ArgumentException("OpenAPI version is required.", nameof(openApiVersion));
        }

        if (string.IsNullOrWhiteSpace(content))
        {
            throw new ArgumentException("Definition content is required.", nameof(content));
        }

        FileName = fileName.Trim();
        Format = normalizedFormat;
        OpenApiVersion = openApiVersion.Trim();
        Content = content;
    }
}
