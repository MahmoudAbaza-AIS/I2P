using Platform.I2P.Domain.ValueObjects;

namespace Platform.I2P.Domain.Entities;

/// <summary>
/// Platform-managed catalog entry for an imported OpenAPI definition and its
/// derived operation inventory. Not an executable connector instance.
/// </summary>
public sealed class ApiConnector
{
    public Guid Id { get; private set; }
    public string Label { get; private set; }
    public OpenApiDefinition Definition { get; private set; }
    public IReadOnlyList<ApiOperation> Operations { get; private set; }
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public string CreatedBy { get; private set; }

    private ApiConnector()
    {
        Label = string.Empty;
        Definition = null!;
        Operations = Array.Empty<ApiOperation>();
        CreatedBy = string.Empty;
    }

    private ApiConnector(
        Guid id,
        string label,
        OpenApiDefinition definition,
        IReadOnlyList<ApiOperation> operations,
        DateTimeOffset createdAtUtc,
        string createdBy)
    {
        Id = id;
        Label = label;
        Definition = definition;
        Operations = operations;
        CreatedAtUtc = createdAtUtc;
        CreatedBy = createdBy;
    }

    public static ApiConnector Create(
        string label,
        OpenApiDefinition definition,
        IReadOnlyList<ApiOperation> operations,
        string createdBy,
        Guid? id = null,
        DateTimeOffset? createdAtUtc = null)
    {
        if (string.IsNullOrWhiteSpace(label))
        {
            throw new ArgumentException("Label is required.", nameof(label));
        }

        ArgumentNullException.ThrowIfNull(definition);
        ArgumentNullException.ThrowIfNull(operations);

        if (string.IsNullOrWhiteSpace(createdBy))
        {
            throw new ArgumentException("CreatedBy is required.", nameof(createdBy));
        }

        var trimmedLabel = label.Trim();
        if (trimmedLabel.Length > 200)
        {
            throw new ArgumentException("Label must be 200 characters or fewer.", nameof(label));
        }

        // Identity is method + path; reject duplicate method/path pairs.
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var op in operations)
        {
            var key = $"{op.Method} {op.Path}";
            if (!seen.Add(key))
            {
                throw new ArgumentException(
                    $"Duplicate operation identity '{key}'. Operations are identified by method and path.",
                    nameof(operations));
            }
        }

        return new ApiConnector(
            id ?? Guid.NewGuid(),
            trimmedLabel,
            definition,
            operations.ToArray(),
            createdAtUtc ?? DateTimeOffset.UtcNow,
            createdBy.Trim());
    }

    public int OperationCount => Operations.Count;
}
