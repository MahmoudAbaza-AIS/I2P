using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using Microsoft.IdentityModel.Tokens;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Endpoints;

public static class AuthEndpoints
{
    private static readonly PasswordHasher<string> Hasher = new();

    public static RouteGroupBuilder MapAuthEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/platform/auth").AllowAnonymous();

        // Explicit Accepts/Produces so Scalar shows a JSON Body editor (not query params).
        group.MapPost("/login", LoginAsync)
            .RequireRateLimiting("i2p-auth")
            .Accepts<LoginRequest>("application/json")
            .Produces<LoginResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .WithName("Login")
            .WithSummary("Issue a local platform JWT for username/password login");

        group.MapPost("/logout", LogoutAsync)
            .Produces(StatusCodes.Status204NoContent)
            .WithName("Logout");

        group.MapPost("/token", TokenAsync)
            .RequireRateLimiting("i2p-auth")
            .Accepts<ModuleTokenRequest>("application/json")
            .Produces<ModuleTokenResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .WithName("ModuleToken")
            .WithSummary("Issue a module client-credentials JWT");

        return api;
    }

    private static async Task<IResult> LoginAsync(
        [FromBody] LoginRequest request,
        I2PDbContext db,
        IConfiguration configuration,
        IHostEnvironment environment,
        IAuditWriter audit,
        ILoggerFactory loggerFactory,
        HttpContext httpContext,
        CancellationToken cancellationToken)
    {
        var logger = loggerFactory.CreateLogger("AuthEndpoints");

        if (!IsLocalPasswordAuthAllowed(configuration, environment))
        {
            return Results.Json(
                new { error = "Local password login is disabled. Authenticate via the configured identity provider." },
                statusCode: StatusCodes.Status403Forbidden);
        }

        if (string.IsNullOrWhiteSpace(request.Username) || string.IsNullOrWhiteSpace(request.Password))
        {
            return Results.Json(new { error = "Invalid username or password." }, statusCode: StatusCodes.Status401Unauthorized);
        }

        var user = await db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
                .ThenInclude(r => r.RolePermissions).ThenInclude(rp => rp.Permission)
            .FirstOrDefaultAsync(u => u.UserName == request.Username.Trim(), cancellationToken);

        if (user is null || user.IsDisabled)
        {
            logger.LogWarning("Login failed for user {Username} from {RemoteIp}",
                request.Username, httpContext.Connection.RemoteIpAddress);

            await audit.WriteAsync(new AuditEvent(
                "LoginFailed",
                request.Username,
                $"Login failed for user '{request.Username}'.",
                Target: request.Username,
                Result: "Failure"));
            await db.SaveChangesAsync(cancellationToken);

            return Results.Json(new { error = "Invalid username or password." }, statusCode: StatusCodes.Status401Unauthorized);
        }

        var verifyResult = Hasher.VerifyHashedPassword(user.UserName, user.PasswordHash, request.Password);
        if (verifyResult == PasswordVerificationResult.Failed)
        {
            logger.LogWarning("Login failed for user {Username} from {RemoteIp}",
                request.Username, httpContext.Connection.RemoteIpAddress);

            await audit.WriteAsync(new AuditEvent(
                "LoginFailed",
                request.Username,
                $"Login failed for user '{request.Username}'.",
                Target: request.Username,
                Result: "Failure"));
            await db.SaveChangesAsync(cancellationToken);

            return Results.Json(new { error = "Invalid username or password." }, statusCode: StatusCodes.Status401Unauthorized);
        }

        var signingKey = configuration["Auth:JwtSigningKey"];
        if (string.IsNullOrWhiteSpace(signingKey))
        {
            return Results.Problem(
                "Local JWT issuance is not configured. Set Auth:JwtSigningKey.",
                statusCode: 500, title: "Configuration error");
        }

        var token = GenerateUserToken(user, signingKey, configuration);

        await audit.WriteAsync(new AuditEvent(
            "LoginSuccess", user.UserName,
            $"User '{user.UserName}' logged in.",
            Target: user.UserName));
        await db.SaveChangesAsync(cancellationToken);

        return Results.Ok(token);
    }

    private static async Task<IResult> LogoutAsync(
        ClaimsPrincipal user,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var actor = user.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "unknown";
        await audit.WriteAsync(new AuditEvent("Logout", actor, $"User '{actor}' logged out."));
        await db.SaveChangesAsync(cancellationToken);
        return Results.NoContent();
    }

    private static async Task<IResult> TokenAsync(
        [FromBody] ModuleTokenRequest request,
        I2PDbContext db,
        IConfiguration configuration,
        IHostEnvironment environment,
        IAuditWriter audit,
        ILoggerFactory loggerFactory,
        CancellationToken cancellationToken)
    {
        var logger = loggerFactory.CreateLogger("AuthEndpoints");

        if (!IsLocalPasswordAuthAllowed(configuration, environment))
        {
            return Results.Json(
                new { error = "Local module token issuance is disabled. Authenticate via the configured identity provider." },
                statusCode: StatusCodes.Status403Forbidden);
        }

        if (string.IsNullOrWhiteSpace(request.ClientId) || string.IsNullOrWhiteSpace(request.ClientSecret))
        {
            return Results.Json(new { error = "Invalid client credentials." }, statusCode: StatusCodes.Status401Unauthorized);
        }

        var module = await db.Modules
            .FirstOrDefaultAsync(m => m.ClientId == request.ClientId.Trim(), cancellationToken);

        if (module is null || module.IsDisabled)
        {
            logger.LogWarning("Module auth failed for clientId {ClientId}", request.ClientId);

            await audit.WriteAsync(new AuditEvent(
                "ModuleAuthFailed",
                request.ClientId,
                $"Module auth failed for clientId '{request.ClientId}'.",
                Target: request.ClientId,
                Result: "Failure"));
            await db.SaveChangesAsync(cancellationToken);

            return Results.Json(new { error = "Invalid client credentials." }, statusCode: StatusCodes.Status401Unauthorized);
        }

        var verifyResult = Hasher.VerifyHashedPassword(module.ClientId, module.ClientSecretHash, request.ClientSecret);
        if (verifyResult == PasswordVerificationResult.Failed)
        {
            logger.LogWarning("Module auth failed for clientId {ClientId}", request.ClientId);

            await audit.WriteAsync(new AuditEvent(
                "ModuleAuthFailed",
                request.ClientId,
                $"Module auth failed for clientId '{request.ClientId}'.",
                Target: request.ClientId,
                Result: "Failure"));
            await db.SaveChangesAsync(cancellationToken);

            return Results.Json(new { error = "Invalid client credentials." }, statusCode: StatusCodes.Status401Unauthorized);
        }

        var signingKey = configuration["Auth:JwtSigningKey"];
        if (string.IsNullOrWhiteSpace(signingKey))
        {
            return Results.Problem(
                "Local JWT issuance is not configured. Set Auth:JwtSigningKey.",
                statusCode: 500, title: "Configuration error");
        }

        var token = GenerateModuleToken(module, signingKey, configuration);

        await audit.WriteAsync(new AuditEvent(
            "ModuleAuthSuccess", module.ClientId,
            $"Module '{module.Name}' (clientId={module.ClientId}) authenticated.",
            Target: module.ClientId));
        await db.SaveChangesAsync(cancellationToken);

        return Results.Ok(token);
    }

    private static bool IsLocalPasswordAuthAllowed(IConfiguration configuration, IHostEnvironment environment) =>
        environment.IsDevelopment() ||
        configuration.GetValue("Auth:AllowLocalPasswordAuth", false);

    private static LoginResponse GenerateUserToken(PlatformUser user, string signingKey, IConfiguration configuration)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey));
        var credentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var tenantId = !string.IsNullOrWhiteSpace(user.TenantId)
            ? user.TenantId.Trim()
            : null;
        if (string.IsNullOrWhiteSpace(tenantId))
        {
            tenantId = configuration["Auth:DevTenantId"];
        }
        if (string.IsNullOrWhiteSpace(tenantId))
        {
            tenantId = configuration["Auth:DefaultTenantId"];
        }
        if (string.IsNullOrWhiteSpace(tenantId))
        {
            throw new InvalidOperationException(
                "Cannot issue a user JWT without a tenant. Set PlatformUser.TenantId or Auth:DefaultTenantId / Auth:DevTenantId.");
        }

        var claims = new List<Claim>
        {
            new(I2PAuthPolicies.ClaimTypes.Subject, user.UserName),
            new("user_id", user.Id.ToString()),
            new("name", user.DisplayName ?? user.UserName),
            // Required by ICurrentUserContext for tenant-scoped queries (exchange history, etc.).
            new(I2PAuthPolicies.ClaimTypes.TenantId, tenantId),
        };

        foreach (var ur in user.UserRoles.Where(ur => ur.Role is { IsDisabled: false }))
        {
            // Short "role" claim matches JwtBearer RoleClaimType used for local JWTs.
            claims.Add(new Claim("role", ur.Role.Name));

            foreach (var rp in ur.Role.RolePermissions.Where(rp => rp.Permission is not null))
            {
                claims.Add(new Claim(I2PAuthPolicies.ClaimTypes.Permission, rp.Permission!.Name));
            }
        }

        var audience = string.IsNullOrWhiteSpace(configuration["Auth:Audience"])
            ? "platform-i2p"
            : configuration["Auth:Audience"]!;
        var expiresAt = DateTime.UtcNow.AddHours(8);

        var token = new JwtSecurityToken(
            issuer: "platform-i2p-local",
            audience: audience,
            claims: claims,
            notBefore: DateTime.UtcNow.AddMinutes(-1),
            expires: expiresAt,
            signingCredentials: credentials);

        var accessToken = new JwtSecurityTokenHandler().WriteToken(token);

        return new LoginResponse(accessToken, new DateTimeOffset(expiresAt, TimeSpan.Zero), "Bearer");
    }

    private static ModuleTokenResponse GenerateModuleToken(PlatformModule module, string signingKey, IConfiguration configuration)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey));
        var credentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var tenantId = configuration["Auth:DefaultTenantId"];
        if (string.IsNullOrWhiteSpace(tenantId))
        {
            tenantId = configuration["Auth:DevTenantId"];
        }
        if (string.IsNullOrWhiteSpace(tenantId))
        {
            throw new InvalidOperationException(
                "Cannot issue a module JWT without Auth:DefaultTenantId (or Auth:DevTenantId).");
        }

        var claims = new List<Claim>
        {
            new(I2PAuthPolicies.ClaimTypes.ClientId, module.ClientId),
            new(I2PAuthPolicies.ClaimTypes.ModuleId, module.Id.ToString()),
            new(I2PAuthPolicies.ClaimTypes.TenantId, tenantId),
        };

        foreach (var scope in module.Scopes.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            claims.Add(new Claim(I2PAuthPolicies.ClaimTypes.Scope, scope));
        }

        var audience = configuration["Auth:Audience"] ?? "platform-i2p";
        var expiresAt = DateTime.UtcNow.AddHours(1);

        var token = new JwtSecurityToken(
            issuer: "platform-i2p-local",
            audience: audience,
            claims: claims,
            notBefore: DateTime.UtcNow.AddMinutes(-1),
            expires: expiresAt,
            signingCredentials: credentials);

        var accessToken = new JwtSecurityTokenHandler().WriteToken(token);
        var expiresIn = (int)(expiresAt - DateTime.UtcNow).TotalSeconds;

        return new ModuleTokenResponse(accessToken, expiresIn, "Bearer");
    }
}

public sealed record LoginRequest(string Username, string Password);
public sealed record LoginResponse(string AccessToken, DateTimeOffset ExpiresAtUtc, string TokenType);
public sealed record ModuleTokenRequest(string ClientId, string ClientSecret);
public sealed record ModuleTokenResponse(string AccessToken, int ExpiresIn, string TokenType);
