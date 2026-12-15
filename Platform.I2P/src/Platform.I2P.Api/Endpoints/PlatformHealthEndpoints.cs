using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Options;
using Platform.I2P.Application.Security;
using Platform.I2P.Infrastructure.Messaging;

namespace Platform.I2P.Api.Endpoints;

public sealed record PlatformHealthResponse(
    string Status,
    DateTimeOffset CheckedAtUtc,
    IReadOnlyList<ComponentHealthEntry> Components);

public sealed record ComponentHealthEntry(
    string Name,
    string Status,
    string? Detail = null);

public static class PlatformHealthEndpoints
{
    private static readonly string[] NotYetBuiltServices =
        ["RTDB", "Historian", "AlarmService", "KpiService", "ScadaPlatform"];

    public static RouteGroupBuilder MapPlatformHealthEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/platform/health")
            .RequireAuthorization(I2PAuthPolicies.HealthRead);

        group.MapGet(string.Empty, GetAsync);

        return api;
    }

    private static async Task<IResult> GetAsync(
        HealthCheckService healthCheckService,
        IOptions<MessagingOptions> messagingOptions,
        CancellationToken cancellationToken)
    {
        var report = await healthCheckService.CheckHealthAsync(
            check => check.Tags.Contains("ready"), cancellationToken);

        var components = new List<ComponentHealthEntry>
        {
            new("Platform", "Healthy", null)
        };

        if (report.Entries.TryGetValue("sqlserver", out var dbEntry))
        {
            var dbStatus = dbEntry.Status == HealthStatus.Healthy ? "Healthy" : "Unhealthy";
            var dbDetail = dbEntry.Status == HealthStatus.Healthy
                ? null
                : "Database is unavailable.";
            components.Add(new ComponentHealthEntry("Database", dbStatus, dbDetail));
        }
        else
        {
            components.Add(new ComponentHealthEntry("Database", "Unknown", null));
        }

        if (!messagingOptions.Value.IsConfigured)
        {
            components.Add(new ComponentHealthEntry("Messaging", "NotAvailable",
                "Messaging is not configured (development mode)."));
        }
        else
        {
            var msgStatus = report.Entries.TryGetValue("messaging", out var msgEntry)
                ? (msgEntry.Status == HealthStatus.Healthy ? "Healthy" : "Unhealthy")
                : "Unknown";
            components.Add(new ComponentHealthEntry("Messaging", msgStatus, null));
        }

        foreach (var service in NotYetBuiltServices)
            components.Add(new ComponentHealthEntry(service, "NotAvailable", null));

        var dbHealthy = components
            .FirstOrDefault(c => c.Name == "Database")?.Status == "Healthy";
        var messagingDegrades = messagingOptions.Value.IsConfigured &&
            components.FirstOrDefault(c => c.Name == "Messaging")?.Status == "Unhealthy";

        var overallStatus = dbHealthy switch
        {
            false => "Unhealthy",
            true when messagingDegrades => "Degraded",
            _ => "Healthy"
        };

        return Results.Ok(new PlatformHealthResponse(overallStatus, DateTimeOffset.UtcNow, components));
    }
}
