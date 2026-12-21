namespace Platform.I2P.Domain.Exceptions;

/// <summary>
/// Raised when a connector or API definition matches one that is already stored.
/// </summary>
public sealed class DuplicateConnectorException : Exception
{
    public const string ApiDefinitionMessage = "Such API definition already exists.";
    public const string ConnectorMessage = "Such connector already exists.";

    public DuplicateConnectorException(string message)
        : base(message)
    {
    }
}
