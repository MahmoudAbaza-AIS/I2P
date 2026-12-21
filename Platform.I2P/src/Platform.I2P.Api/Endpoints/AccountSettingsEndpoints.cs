using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Infrastructure.Persistence;

namespace Platform.I2P.Api.Endpoints;

/// <summary>
/// Profile and preference settings for the signed-in account, plus administrator
/// management of other accounts.
/// </summary>
public static class AccountSettingsEndpoints
{
    private static readonly PasswordHasher<string> Hasher = new();
    private static readonly string[] Themes = ["light", "dark", "high-contrast"];
    private static readonly string[] Languages = ["en", "ar"];
    private static readonly string[] ConnectorViews = ["list", "tree"];

    public static RouteGroupBuilder MapAccountSettingsEndpoints(this RouteGroupBuilder api)
    {
        var me = api.MapGroup("/platform/account").RequireAuthorization();
        me.MapGet(string.Empty, GetMeAsync);
        me.MapPut("/profile", UpdateMyProfileAsync);
        me.MapPut("/password", ChangeMyPasswordAsync);
        me.MapPut("/preferences", UpdateMyPreferencesAsync);

        var admin = api.MapGroup("/platform/account/users")
            .RequireAuthorization(I2PAuthPolicies.UsersManage);
        admin.MapGet(string.Empty, ListAccountsAsync);
        admin.MapGet("/roles", ListRolesAsync);
        admin.MapPut("/{id:guid}", UpdateAccountAsync);
        admin.MapPut("/{id:guid}/password", ResetAccountPasswordAsync);
        admin.MapPut("/{id:guid}/status", SetAccountStatusAsync);

        return api;
    }

    private static async Task<IResult> GetMeAsync(
        ClaimsPrincipal principal,
        I2PDbContext db,
        CancellationToken cancellationToken)
    {
        var user = await FindCurrentUserAsync(principal, db, cancellationToken);
        return user is null ? Results.NotFound() : Results.Ok(AccountDto.FromEntity(user));
    }

    private static async Task<IResult> UpdateMyProfileAsync(
        UpdateProfileRequest request,
        ClaimsPrincipal principal,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var user = await FindCurrentUserAsync(principal, db, cancellationToken);
        if (user is null) return Results.NotFound();

        var error = await ApplyProfileAsync(user, request.UserName, request.DisplayName, request.Email, db, cancellationToken);
        if (error is not null) return error;

        user.UpdatedAtUtc = DateTimeOffset.UtcNow;
        await audit.WriteAsync(new AuditEvent(
            "ProfileUpdated", user.UserName,
            $"User '{user.UserName}' updated their profile.",
            Target: user.UserName));
        await db.SaveChangesAsync(cancellationToken);
        return Results.Ok(AccountDto.FromEntity(user));
    }

    private static async Task<IResult> ChangeMyPasswordAsync(
        ChangePasswordRequest request,
        ClaimsPrincipal principal,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var user = await FindCurrentUserAsync(principal, db, cancellationToken);
        if (user is null) return Results.NotFound();

        if (string.IsNullOrEmpty(request.CurrentPassword) ||
            Hasher.VerifyHashedPassword(user.UserName, user.PasswordHash, request.CurrentPassword) == PasswordVerificationResult.Failed)
        {
            return Results.Problem("The current password is incorrect.", statusCode: 400, title: "Validation failed");
        }

        var passwordError = ValidatePassword(request.NewPassword);
        if (passwordError is not null) return passwordError;

        user.PasswordHash = Hasher.HashPassword(user.UserName, request.NewPassword!);
        user.UpdatedAtUtc = DateTimeOffset.UtcNow;
        await audit.WriteAsync(new AuditEvent(
            "PasswordChanged", user.UserName,
            $"User '{user.UserName}' changed their password.",
            Target: user.UserName));
        await db.SaveChangesAsync(cancellationToken);
        return Results.NoContent();
    }

    private static async Task<IResult> UpdateMyPreferencesAsync(
        UpdatePreferencesRequest request,
        ClaimsPrincipal principal,
        I2PDbContext db,
        CancellationToken cancellationToken)
    {
        var user = await FindCurrentUserAsync(principal, db, cancellationToken);
        if (user is null) return Results.NotFound();

        var error = ApplyPreferences(user, request);
        if (error is not null) return error;

        user.UpdatedAtUtc = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(cancellationToken);
        return Results.Ok(AccountDto.FromEntity(user));
    }

    private static async Task<IResult> ListAccountsAsync(I2PDbContext db, CancellationToken cancellationToken)
    {
        var users = await db.Users
            .AsNoTracking()
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .OrderBy(u => u.UserName)
            .ToListAsync(cancellationToken);

        return Results.Ok(users.Select(AccountDto.FromEntity));
    }

    private static async Task<IResult> ListRolesAsync(I2PDbContext db, CancellationToken cancellationToken)
    {
        var roles = await db.Roles
            .AsNoTracking()
            .Where(r => !r.IsDisabled)
            .OrderBy(r => r.Name)
            .Select(r => new AccountRoleDto(r.Id, r.Name, r.Description))
            .ToListAsync(cancellationToken);
        return Results.Ok(roles);
    }

    private static async Task<IResult> UpdateAccountAsync(
        Guid id,
        AdminUpdateAccountRequest request,
        ClaimsPrincipal principal,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var user = await db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
        if (user is null) return Results.NotFound();

        var current = await FindCurrentUserAsync(principal, db, cancellationToken);

        var error = await ApplyProfileAsync(user, request.UserName, request.DisplayName, request.Email, db, cancellationToken);
        if (error is not null) return error;

        error = ApplyPreferences(user, new UpdatePreferencesRequest(
            request.Theme, request.Language, request.SidebarCollapsed, request.ConnectorView));
        if (error is not null) return error;

        if (request.RoleNames is not null)
        {
            var names = request.RoleNames
                .Where(name => !string.IsNullOrWhiteSpace(name))
                .Select(name => name.Trim())
                .Distinct(StringComparer.Ordinal)
                .ToArray();

            var roles = await db.Roles
                .Where(r => names.Contains(r.Name) && !r.IsDisabled)
                .ToListAsync(cancellationToken);

            if (roles.Count != names.Length)
            {
                return Results.Problem("One or more roles were not found.", statusCode: 400, title: "Validation failed");
            }

            if (current?.Id == user.Id &&
                user.UserRoles.Any(ur => ur.Role.Name is "Administrator" or "Integration.Admin") &&
                !roles.Any(r => r.Name is "Administrator" or "Integration.Admin"))
            {
                return Results.Problem("You cannot remove your own administrator role.", statusCode: 400, title: "Validation failed");
            }

            db.UserRoles.RemoveRange(user.UserRoles);
            foreach (var role in roles)
            {
                db.UserRoles.Add(new UserRole { UserId = user.Id, RoleId = role.Id });
            }
        }

        user.UpdatedAtUtc = DateTimeOffset.UtcNow;
        var actor = current?.UserName ?? "admin";
        await audit.WriteAsync(new AuditEvent(
            "AccountUpdated", actor,
            $"Account '{user.UserName}' (id={user.Id}) was updated.",
            Target: user.UserName));
        await db.SaveChangesAsync(cancellationToken);

        await db.Entry(user).Collection(u => u.UserRoles).Query()
            .Include(ur => ur.Role)
            .LoadAsync(cancellationToken);

        return Results.Ok(AccountDto.FromEntity(user));
    }

    private static async Task<IResult> ResetAccountPasswordAsync(
        Guid id,
        ResetPasswordRequest request,
        ClaimsPrincipal principal,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
        if (user is null) return Results.NotFound();

        var passwordError = ValidatePassword(request.NewPassword);
        if (passwordError is not null) return passwordError;

        user.PasswordHash = Hasher.HashPassword(user.UserName, request.NewPassword!);
        user.UpdatedAtUtc = DateTimeOffset.UtcNow;

        var actor = principal.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        await audit.WriteAsync(new AuditEvent(
            "PasswordReset", actor,
            $"Password for account '{user.UserName}' was reset.",
            Target: user.UserName));
        await db.SaveChangesAsync(cancellationToken);
        return Results.NoContent();
    }

    private static async Task<IResult> SetAccountStatusAsync(
        Guid id,
        AccountStatusRequest request,
        ClaimsPrincipal principal,
        I2PDbContext db,
        IAuditWriter audit,
        CancellationToken cancellationToken)
    {
        var user = await db.Users
            .Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
        if (user is null) return Results.NotFound();

        var current = await FindCurrentUserAsync(principal, db, cancellationToken);
        if (request.IsDisabled && (user.IsSystem || current?.Id == user.Id))
        {
            return Results.Problem(
                user.IsSystem ? "The system administrator account cannot be disabled." : "You cannot disable your own account.",
                statusCode: 400,
                title: "Validation failed");
        }

        user.IsDisabled = request.IsDisabled;
        user.UpdatedAtUtc = DateTimeOffset.UtcNow;

        var actor = current?.UserName ?? "admin";
        await audit.WriteAsync(new AuditEvent(
            request.IsDisabled ? "UserDisabled" : "UserEnabled", actor,
            $"Account '{user.UserName}' was {(request.IsDisabled ? "disabled" : "enabled")}.",
            Target: user.UserName));
        await db.SaveChangesAsync(cancellationToken);
        return Results.Ok(AccountDto.FromEntity(user));
    }

    private static async Task<PlatformUser?> FindCurrentUserAsync(
        ClaimsPrincipal principal,
        I2PDbContext db,
        CancellationToken cancellationToken)
    {
        var query = db.Users.Include(u => u.UserRoles).ThenInclude(ur => ur.Role);

        var idValue = principal.FindFirst("user_id")?.Value;
        if (Guid.TryParse(idValue, out var id))
        {
            var byId = await query.FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
            if (byId is not null) return byId;
        }

        var username = principal.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value
            ?? principal.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (string.IsNullOrWhiteSpace(username)) return null;

        return await query.FirstOrDefaultAsync(u => u.UserName == username, cancellationToken);
    }

    private static async Task<IResult?> ApplyProfileAsync(
        PlatformUser user,
        string? userName,
        string? displayName,
        string? email,
        I2PDbContext db,
        CancellationToken cancellationToken)
    {
        if (userName is not null)
        {
            var trimmed = userName.Trim();
            if (trimmed.Length == 0)
                return Results.Problem("Username is required.", statusCode: 400, title: "Validation failed");
            if (trimmed.Length > 200)
                return Results.Problem("Username must be 200 characters or fewer.", statusCode: 400, title: "Validation failed");
            if (trimmed.Any(char.IsWhiteSpace))
                return Results.Problem("Username cannot contain spaces.", statusCode: 400, title: "Validation failed");

            var taken = await db.Users.AnyAsync(u => u.Id != user.Id && u.UserName == trimmed, cancellationToken);
            if (taken)
                return Results.Problem($"Username '{trimmed}' is already in use.", statusCode: 409, title: "Conflict");

            user.UserName = trimmed;
        }

        if (displayName is not null)
        {
            var trimmed = displayName.Trim();
            if (trimmed.Length > 200)
                return Results.Problem("Display name must be 200 characters or fewer.", statusCode: 400, title: "Validation failed");
            user.DisplayName = trimmed.Length == 0 ? null : trimmed;
        }

        if (email is not null)
        {
            var trimmed = email.Trim();
            if (trimmed.Length > 256)
                return Results.Problem("Email must be 256 characters or fewer.", statusCode: 400, title: "Validation failed");
            if (trimmed.Length > 0 && (!trimmed.Contains('@') || trimmed.StartsWith('@') || trimmed.EndsWith('@') || trimmed.Any(char.IsWhiteSpace)))
                return Results.Problem("Enter a valid email address.", statusCode: 400, title: "Validation failed");
            user.Email = trimmed.Length == 0 ? null : trimmed;
        }

        return null;
    }

    private static IResult? ApplyPreferences(PlatformUser user, UpdatePreferencesRequest request)
    {
        if (request.Theme is not null)
        {
            if (!Themes.Contains(request.Theme))
                return Results.Problem("Theme must be light, dark, or high-contrast.", statusCode: 400, title: "Validation failed");
            user.ThemePreference = request.Theme;
        }

        if (request.Language is not null)
        {
            if (!Languages.Contains(request.Language))
                return Results.Problem("Language must be en or ar.", statusCode: 400, title: "Validation failed");
            user.LanguagePreference = request.Language;
        }

        if (request.SidebarCollapsed is not null)
        {
            user.SidebarCollapsed = request.SidebarCollapsed.Value;
        }

        if (request.ConnectorView is not null)
        {
            if (!ConnectorViews.Contains(request.ConnectorView))
                return Results.Problem("Connector view must be list or tree.", statusCode: 400, title: "Validation failed");
            user.ConnectorViewPreference = request.ConnectorView;
        }

        return null;
    }

    private static IResult? ValidatePassword(string? password)
    {
        if (string.IsNullOrWhiteSpace(password) || password.Length < 8)
            return Results.Problem("Password must be at least 8 characters.", statusCode: 400, title: "Validation failed");
        if (password.Length > 128)
            return Results.Problem("Password must be 128 characters or fewer.", statusCode: 400, title: "Validation failed");
        return null;
    }
}

public sealed record AccountDto(
    Guid Id,
    string UserName,
    string? DisplayName,
    string? Email,
    string TenantId,
    bool IsDisabled,
    bool IsSystem,
    IReadOnlyList<string> Roles,
    string? Theme,
    string? Language,
    bool SidebarCollapsed,
    string? ConnectorView,
    DateTimeOffset CreatedAtUtc,
    DateTimeOffset? UpdatedAtUtc)
{
    internal static AccountDto FromEntity(PlatformUser u) =>
        new(
            u.Id,
            u.UserName,
            u.DisplayName,
            u.Email,
            u.TenantId,
            u.IsDisabled,
            u.IsSystem,
            u.UserRoles.Where(ur => ur.Role is not null).Select(ur => ur.Role.Name).OrderBy(n => n).ToList(),
            u.ThemePreference,
            u.LanguagePreference,
            u.SidebarCollapsed,
            u.ConnectorViewPreference,
            u.CreatedAtUtc,
            u.UpdatedAtUtc);
}

public sealed record AccountRoleDto(Guid Id, string Name, string? Description);
public sealed record UpdateProfileRequest(string? UserName, string? DisplayName, string? Email);
public sealed record ChangePasswordRequest(string? CurrentPassword, string? NewPassword);
public sealed record UpdatePreferencesRequest(string? Theme, string? Language, bool? SidebarCollapsed, string? ConnectorView);
public sealed record ResetPasswordRequest(string? NewPassword);
public sealed record AccountStatusRequest(bool IsDisabled);
public sealed record AdminUpdateAccountRequest(
    string? UserName,
    string? DisplayName,
    string? Email,
    IReadOnlyList<string>? RoleNames,
    string? Theme,
    string? Language,
    bool? SidebarCollapsed,
    string? ConnectorView);
