using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Policy;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Security;

/// <summary>
/// Wraps the default authorization middleware result handling with security-audit writing (I2P-165).
/// Registered as singleton; uses IServiceScopeFactory to resolve scoped DbContext safely.
/// </summary>
public sealed class AuditingAuthorizationMiddlewareResultHandler : IAuthorizationMiddlewareResultHandler
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly ILogger<AuditingAuthorizationMiddlewareResultHandler> _logger;

    public AuditingAuthorizationMiddlewareResultHandler(
        IServiceScopeFactory scopeFactory,
        ILogger<AuditingAuthorizationMiddlewareResultHandler> logger)
    {
        _scopeFactory = scopeFactory;
        _logger = logger;
    }

    public async Task HandleAsync(
        RequestDelegate next,
        HttpContext context,
        AuthorizationPolicy policy,
        PolicyAuthorizationResult authorizeResult)
    {
        if (authorizeResult.Succeeded)
        {
            await next(context);
            return;
        }

        var path = context.Request.Path.Value ?? "/";
        var actor = context.User.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "anonymous";

        if (authorizeResult.Forbidden)
        {
            var reason = authorizeResult.AuthorizationFailure?.FailureReasons
                .FirstOrDefault()?.Message ?? "policy requirements not met";

            await AuditAsync("AuthorizationDenied", actor,
                $"Access to {path} denied: {reason}", context.RequestAborted);

            if (policy.AuthenticationSchemes.Count > 0)
            {
                foreach (var scheme in policy.AuthenticationSchemes)
                    await context.ForbidAsync(scheme);
            }
            else
            {
                await context.ForbidAsync();
            }
            return;
        }

        if (authorizeResult.Challenged)
        {
            await AuditAsync("AuthenticationFailed", actor,
                $"Authentication required for {path}.", context.RequestAborted);

            if (policy.AuthenticationSchemes.Count > 0)
            {
                foreach (var scheme in policy.AuthenticationSchemes)
                    await context.ChallengeAsync(scheme);
            }
            else
            {
                await context.ChallengeAsync();
            }
        }
    }

    private async Task AuditAsync(
        string action, string actor, string details, CancellationToken cancellationToken)
    {
        try
        {
            await using var scope = _scopeFactory.CreateAsyncScope();
            var auditWriter = scope.ServiceProvider.GetRequiredService<IAuditWriter>();
            var db = scope.ServiceProvider.GetRequiredService<I2PDbContext>();
            await auditWriter.WriteAsync(action, actor, details, cancellationToken);
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (Exception ex)
        {
            // Best-effort: never let audit failure break the auth response.
            _logger.LogWarning(ex,
                "Failed to write audit record for {Action} by {Actor}", action, actor);
        }
    }
}
