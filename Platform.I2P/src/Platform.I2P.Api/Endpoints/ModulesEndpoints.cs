using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Endpoints;

public static class ModulesEndpoints
{
    private static readonly PasswordHasher<string> SecretHasher = new();

    public static RouteGroupBuilder MapModulesEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/platform/modules")
            .RequireAuthorization(I2PAuthPolicies.ModulesManage);

        group.MapGet(string.Empty, ListAsync);
        group.MapPost(string.Empty, RegisterAsync);
        group.MapPost("/{id:guid}/disable", DisableAsync);

        return api;
    }

    private static async Task<IResult> ListAsync(I2PDbContext db, CancellationToken cancellationToken)
    {
        var modules = await db.Modules
            .AsNoTracking()
            .OrderBy(m => m.Name)
            .Select(m => ModuleDto.FromEntity(m))
            .ToListAsync(cancellationToken);

        return Results.Ok(modules);
    }

    private static async Task<IResult> RegisterAsync(
        RegisterModuleRequest request,
        ClaimsPrincipal user,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.ClientId))
            return Results.Problem("ClientId is required.", statusCode: 400, title: "Validation failed");
        if (string.IsNullOrWhiteSpace(request.ClientSecret))
            return Results.Problem("ClientSecret is required.", statusCode: 400, title: "Validation failed");
        if (string.IsNullOrWhiteSpace(request.Name))
            return Results.Problem("Name is required.", statusCode: 400, title: "Validation failed");

        var exists = await db.Modules.AnyAsync(m => m.ClientId == request.ClientId.Trim(), cancellationToken);
        if (exists)
            return Results.Problem($"Module with clientId '{request.ClientId.Trim()}' already exists.", statusCode: 409, title: "Conflict");

        var module = new PlatformModule
        {
            Id = Guid.NewGuid(),
            ClientId = request.ClientId.Trim(),
            ClientSecretHash = SecretHasher.HashPassword(request.ClientId.Trim(), request.ClientSecret),
            Name = request.Name.Trim(),
            IsDisabled = false,
            Scopes = request.Scopes?.Trim() ?? string.Empty,
            CreatedAtUtc = DateTimeOffset.UtcNow,
        };

        db.Modules.Add(module);

        var actor = user.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync(new AuditEvent(
            "ModuleRegistered", actor,
            $"Module '{module.Name}' (clientId={module.ClientId}) registered.",
            Target: module.ClientId));

        await db.SaveChangesAsync(cancellationToken);

        return Results.Created("/api/v1/platform/modules", ModuleDto.FromEntity(module));
    }

    private static async Task<IResult> DisableAsync(
        Guid id,
        ClaimsPrincipal user,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var module = await db.Modules.FirstOrDefaultAsync(m => m.Id == id, cancellationToken);
        if (module is null) return Results.NotFound();

        module.IsDisabled = true;
        module.UpdatedAtUtc = DateTimeOffset.UtcNow;

        var actor = user.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync(new AuditEvent(
            "ModuleDisabled", actor,
            $"Module '{module.Name}' (clientId={module.ClientId}) disabled.",
            Target: module.ClientId));

        await db.SaveChangesAsync(cancellationToken);
        return Results.NoContent();
    }
}

public sealed record ModuleDto(
    Guid Id,
    string ClientId,
    string Name,
    bool IsDisabled,
    string Scopes,
    DateTimeOffset CreatedAtUtc,
    DateTimeOffset? UpdatedAtUtc)
{
    internal static ModuleDto FromEntity(PlatformModule m) =>
        new(m.Id, m.ClientId, m.Name, m.IsDisabled, m.Scopes, m.CreatedAtUtc, m.UpdatedAtUtc);
}

public sealed record RegisterModuleRequest(string ClientId, string ClientSecret, string Name, string? Scopes);
