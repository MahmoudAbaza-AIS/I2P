namespace Platform.I2P.Domain.Entities;

/// <summary>
/// A connector configuration saved from the Connector Control Center.
/// Stores the chosen catalog type, instance identifier, label, and parameter document.
/// </summary>
public sealed class ConfiguredConnectorInstance
{
    public const string ConfiguredState = "Configured";
    public const string ConnectedState = "Connected";
    public const string StoppedState = "Stopped";
    public const string FaultedState = "Faulted";

    public Guid Id { get; private set; }
    public string TenantId { get; private set; }
    public string InstanceId { get; private set; }
    public string Label { get; private set; }
    public string Type { get; private set; }
    public string Parameters { get; private set; }
    public string ParametersFormat { get; private set; }
    public string State { get; private set; }
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public string CreatedBy { get; private set; }
    public bool? LastTestSucceeded { get; private set; }
    public DateTimeOffset? LastTestedAtUtc { get; private set; }
    public string? LastTestMessage { get; private set; }
    public DateTimeOffset? StateChangedAtUtc { get; private set; }

    private ConfiguredConnectorInstance()
    {
        TenantId = string.Empty;
        InstanceId = string.Empty;
        Label = string.Empty;
        Type = string.Empty;
        Parameters = string.Empty;
        ParametersFormat = "json";
        State = ConfiguredState;
        CreatedBy = string.Empty;
    }

    public static ConfiguredConnectorInstance Create(
        string tenantId,
        string instanceId,
        string label,
        string type,
        string parameters,
        string parametersFormat,
        string createdBy,
        Guid? id = null,
        DateTimeOffset? createdAtUtc = null)
    {
        return new ConfiguredConnectorInstance
        {
            Id = id ?? Guid.NewGuid(),
            TenantId = Require(tenantId, nameof(tenantId), 100),
            InstanceId = Require(instanceId, nameof(instanceId), 100),
            Label = Require(label, nameof(label), 200),
            Type = Require(type, nameof(type), 50).ToLowerInvariant(),
            Parameters = parameters ?? string.Empty,
            ParametersFormat = string.IsNullOrWhiteSpace(parametersFormat) ? "json" : parametersFormat.Trim().ToLowerInvariant(),
            State = ConfiguredState,
            CreatedAtUtc = createdAtUtc ?? DateTimeOffset.UtcNow,
            CreatedBy = string.IsNullOrWhiteSpace(createdBy) ? "unknown" : createdBy.Trim()
        };
    }

    public void RestoreLifecycle(
        string? state,
        bool? lastTestSucceeded,
        DateTimeOffset? lastTestedAtUtc,
        string? lastTestMessage,
        DateTimeOffset? stateChangedAtUtc)
    {
        if (!string.IsNullOrWhiteSpace(state))
        {
            State = state;
        }

        LastTestSucceeded = lastTestSucceeded;
        LastTestedAtUtc = lastTestedAtUtc;
        LastTestMessage = lastTestMessage;
        StateChangedAtUtc = stateChangedAtUtc;
    }

    public void ChangeState(string state)
    {
        State = state;
        StateChangedAtUtc = DateTimeOffset.UtcNow;
    }

    public void RecordTest(bool succeeded, string message, bool updateState)
    {
        LastTestSucceeded = succeeded;
        LastTestedAtUtc = DateTimeOffset.UtcNow;
        LastTestMessage = message.Length > 500 ? message[..500] : message;
        if (updateState)
        {
            ChangeState(succeeded ? ConnectedState : FaultedState);
        }
    }

    private static string Require(string? value, string name, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            throw new ArgumentException($"{name} is required.", name);
        }

        var trimmed = value.Trim();
        if (trimmed.Length > maxLength)
        {
            throw new ArgumentException($"{name} must be {maxLength} characters or fewer.", name);
        }

        return trimmed;
    }
}
