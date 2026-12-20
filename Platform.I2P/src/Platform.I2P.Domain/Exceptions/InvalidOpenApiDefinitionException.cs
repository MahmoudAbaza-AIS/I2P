namespace Platform.I2P.Domain.Exceptions;

/// <summary>
/// Raised when an uploaded OpenAPI definition is rejected (malformed, unsupported
/// version, external refs, size/depth limits, etc.).
/// </summary>
public sealed class InvalidOpenApiDefinitionException : Exception
{
    public InvalidOpenApiDefinitionException(string message)
        : base(message)
    {
    }

    public InvalidOpenApiDefinitionException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
