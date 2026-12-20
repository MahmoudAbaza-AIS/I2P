namespace Platform.I2P.Contracts.Dtos;

/// <summary>Result of a Test, Start, or Stop action on a connector instance.</summary>
public sealed record ConnectorActionResultDto(
    Guid Id,
    string Source,
    string Action,
    bool Succeeded,
    string State,
    string Code,
    string Message);
