using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using Platform.I2P.Application.Security;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Security;

/// <summary>
/// Strips role claims that map to disabled <see cref="Domain.Entities.PlatformRole"/> rows (I2P-163).
/// After transformation, <c>RequireRole</c> policies no longer succeed for disabled roles.
/// </summary>
public sealed class DisabledRoleClaimsTransformation : IClaimsTransformation
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly ILogger<DisabledRoleClaimsTransformation> _logger;

    public DisabledRoleClaimsTransformation(
        IServiceScopeFactory scopeFactory,
        ILogger<DisabledRoleClaimsTransformation> logger)
    {
        _scopeFactory = scopeFactory;
        _logger = logger;
    }

    public async Task<ClaimsPrincipal> TransformAsync(ClaimsPrincipal principal)
    {
        if (principal.Identity is not { IsAuthenticated: true })
        {
            return principal;
        }

        var roleClaims = principal.FindAll(ClaimTypes.Role)
            .Concat(principal.FindAll("role"))
            .ToList();

        if (roleClaims.Count == 0)
        {
            return principal;
        }

        HashSet<string> disabledNames;
        try
        {
            await using var scope = _scopeFactory.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<I2PDbContext>();
            disabledNames = (await db.Roles.AsNoTracking()
                    .Where(r => r.IsDisabled)
                    .Select(r => r.Name)
                    .ToListAsync())
                .ToHashSet(StringComparer.Ordinal);
        }
        catch (Exception ex)
        {
            // Fail open on DB errors so readiness/auth bootstrap is not bricked; log for ops.
            _logger.LogWarning(ex, "Could not load disabled roles for claims transformation.");
            return principal;
        }

        if (disabledNames.Count == 0)
        {
            return principal;
        }

        var source = principal.Identities.FirstOrDefault(i => i.IsAuthenticated)
                     ?? principal.Identity as ClaimsIdentity;
        if (source is null)
        {
            return principal;
        }

        var kept = source.Claims
            .Where(c =>
            {
                var isRole = c.Type == ClaimTypes.Role || c.Type == "role" ||
                             c.Type == source.RoleClaimType;
                return !isRole || !disabledNames.Contains(c.Value);
            })
            .ToList();

        if (kept.Count == source.Claims.Count())
        {
            return principal;
        }

        foreach (var removed in source.Claims.Except(kept))
        {
            _logger.LogInformation(
                "Removed disabled role claim {Role} for subject {Subject}",
                removed.Value,
                principal.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "(unknown)");
        }

        var filtered = new ClaimsIdentity(
            kept,
            source.AuthenticationType,
            source.NameClaimType,
            source.RoleClaimType);
        return new ClaimsPrincipal(filtered);
    }
}
