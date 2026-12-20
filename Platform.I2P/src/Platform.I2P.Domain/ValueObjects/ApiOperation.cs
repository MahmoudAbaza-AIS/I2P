namespace Platform.I2P.Domain.ValueObjects;

/// <summary>
/// One HTTP operation derived from an OpenAPI document.
/// Identity is <see cref="Method"/> + <see cref="Path"/> (not operationId).
/// </summary>
public sealed class ApiOperation
{
    public string Method { get; }
    public string Path { get; }
    public string? OperationId { get; }
    public string? Summary { get; }
    public IReadOnlyList<ApiQueryParameter> QueryParameters { get; }

    public ApiOperation(
        string method,
        string path,
        string? operationId,
        string? summary,
        IReadOnlyList<ApiQueryParameter>? queryParameters = null)
    {
        if (string.IsNullOrWhiteSpace(method))
        {
            throw new ArgumentException("HTTP method is required.", nameof(method));
        }

        if (string.IsNullOrWhiteSpace(path))
        {
            throw new ArgumentException("Path is required.", nameof(path));
        }

        Method = method.Trim().ToUpperInvariant();
        Path = path.Trim();
        OperationId = string.IsNullOrWhiteSpace(operationId) ? null : operationId.Trim();
        Summary = string.IsNullOrWhiteSpace(summary) ? null : summary.Trim();
        QueryParameters = queryParameters?.ToArray() ?? Array.Empty<ApiQueryParameter>();
    }
}

/// <summary>Query parameter attached to an operation (path-level + operation-level merged).</summary>
public sealed class ApiQueryParameter
{
    public string Name { get; }
    public bool Required { get; }

    public ApiQueryParameter(string name, bool required)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            throw new ArgumentException("Parameter name is required.", nameof(name));
        }

        Name = name.Trim();
        Required = required;
    }
}
