namespace Platform.I2P.Contracts.Dtos;

/// <summary>List projection — metadata only; no raw file or operations.</summary>
public sealed record ApiConnectorListItemDto(
    Guid Id,
    string Label,
    string OpenApiVersion,
    int OperationCount,
    DateTimeOffset CreatedAtUtc,
    string State = "Imported");

/// <summary>Detail projection — metadata + operations; no raw file content.</summary>
public sealed record ApiConnectorDetailDto(
    Guid Id,
    string Label,
    string FileName,
    string Format,
    string OpenApiVersion,
    int OperationCount,
    DateTimeOffset CreatedAtUtc,
    string CreatedBy,
    IReadOnlyList<ApiOperationDto> Operations);

public sealed record ApiOperationDto(
    string Method,
    string Path,
    string? OperationId,
    string? Summary,
    IReadOnlyList<ApiQueryParameterDto> QueryParameters);

public sealed record ApiQueryParameterDto(string Name, bool Required);

/// <summary>201 Created body — connector id only.</summary>
public sealed record ImportApiConnectorResultDto(Guid Id);
