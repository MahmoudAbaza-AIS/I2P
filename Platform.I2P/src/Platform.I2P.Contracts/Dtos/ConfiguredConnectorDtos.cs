namespace Platform.I2P.Contracts.Dtos;

public sealed record ConnectorTypeDto(
    string Type,
    string DisplayName,
    string Category,
    bool ProductionDriver,
    bool ReadSupported,
    bool WriteSupported,
    bool Configurable);

public sealed record ConfiguredConnectorListItemDto(
    Guid Id,
    string InstanceId,
    string Label,
    string Type,
    string TypeDisplayName,
    string State,
    string Driver,
    bool ReadSupported,
    bool WriteSupported,
    DateTimeOffset CreatedAtUtc);

public sealed record ConfiguredConnectorDetailDto(
    Guid Id,
    string InstanceId,
    string Label,
    string Type,
    string TypeDisplayName,
    string State,
    string Parameters,
    string ParametersFormat,
    DateTimeOffset CreatedAtUtc,
    string CreatedBy);

public sealed record CreateConfiguredConnectorRequest(
    string InstanceId,
    string Label,
    string Type,
    string Parameters,
    string? ParametersFormat);

public sealed record ConfiguredConnectorIdDto(Guid Id, string InstanceId);
