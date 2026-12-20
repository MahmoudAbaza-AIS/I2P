using System.Net.Mime;
using System.Text;
using System.Text.Json;
using System.Threading.RateLimiting;
using Asp.Versioning;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Policy;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;
using Platform.I2P.Api.Endpoints;
using Platform.I2P.Api.Middleware;
using Platform.I2P.Api.OpenApi;
using Platform.I2P.Api.Security;
using Platform.I2P.Application;
using Platform.I2P.Application.Security;
using Platform.I2P.Connectors.Cmms;
using Platform.I2P.Connectors.Gis;
using Platform.I2P.Connectors.Lims;
using Platform.I2P.Connectors.Mes;
using Platform.I2P.Connectors.HttpApi;
using Platform.I2P.Connectors.Sap;
using Platform.I2P.Infrastructure;
using Platform.I2P.Infrastructure.HttpApi;
using Platform.I2P.Infrastructure.Messaging;
using Platform.I2P.Infrastructure.Mongo;
using Platform.I2P.Infrastructure.Observability;
using Platform.I2P.Infrastructure.Persistence;
using Serilog;

namespace Platform.I2P.Api;

public partial class Program
{
    public static async Task Main(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);

        builder.Host.UseSerilog((ctx, cfg) =>
            cfg.ReadFrom.Configuration(ctx.Configuration)
                .Enrich.FromLogContext()
                .Enrich.WithEnvironmentName()
                .Enrich.WithThreadId()
                .Enrich.With<SensitiveDataMaskingEnricher>()
                .WriteTo.Console());

        builder.Services.AddHttpContextAccessor();
        builder.Services.AddScoped<ICurrentUserContext, HttpCurrentUserContext>();

        // Auth options with startup validation (I2P-168)
        builder.Services.AddOptions<AuthOptions>()
            .Bind(builder.Configuration.GetSection(AuthOptions.SectionName))
            .ValidateOnStart();
        builder.Services.AddSingleton<IValidateOptions<AuthOptions>, AuthOptionsValidator>();

        builder.Services.AddI2PApplication();
        builder.Services.AddI2PInfrastructure(builder.Configuration, builder.Environment);
        builder.Services.AddSapConnector(builder.Configuration);
        builder.Services.AddMesConnector(builder.Configuration);
        builder.Services.AddCmmsConnector(builder.Configuration);
        builder.Services.AddGisConnector(builder.Configuration);
        builder.Services.AddLimsConnector(builder.Configuration);
        builder.Services.AddHttpApiConnector(builder.Configuration);
        builder.Services.AddConfiguredConnectorConnectionTester();

        // RFC 9457 Problem Details + global exception handler (I2P-171)
        builder.Services.AddProblemDetails();
        builder.Services.AddExceptionHandler<GlobalExceptionHandler>();

        // Security audit handler (I2P-165)
        builder.Services.AddSingleton<IAuthorizationMiddlewareResultHandler, AuditingAuthorizationMiddlewareResultHandler>();

        // Strip disabled role claims so RequireRole policies honor IsDisabled (I2P-163)
        builder.Services.AddScoped<Microsoft.AspNetCore.Authentication.IClaimsTransformation, DisabledRoleClaimsTransformation>();

        // API versioning metadata retained for OpenAPI/docs; routes use fixed /api/v1 Minimal APIs.
        builder.Services.AddApiVersioning(options =>
        {
            options.DefaultApiVersion = new ApiVersion(1, 0);
            options.AssumeDefaultVersionWhenUnspecified = true;
            options.ReportApiVersions = true;
            options.ApiVersionReader = ApiVersionReader.Combine(
                new UrlSegmentApiVersionReader(),
                new HeaderApiVersionReader("X-API-Version")
            );
        });

        builder.Services.AddI2POpenApi();
        builder.Services.AddHealthChecks()
            .AddDbContextCheck<I2PDbContext>("sqlserver", tags: ["ready"])
            .AddCheck<MessagingHealthCheck>("messaging", tags: ["ready"])
            .AddCheck<MongoDbHealthCheck>("mongodb", tags: ["ready"]);

        ConfigureAuthentication(builder);
        ConfigureAuthorization(builder.Services);

        builder.Services.AddRateLimiter(options =>
        {
            var permitLimit = builder.Configuration.GetValue("RateLimiting:PermitLimit", 120);
            var authPermitLimit = builder.Configuration.GetValue("RateLimiting:AuthPermitLimit", 30);

            options.AddPolicy("i2p", httpContext =>
            {
                var partitionKey = ResolveRateLimitPartition(httpContext);
                return RateLimitPartition.GetFixedWindowLimiter(
                    partitionKey,
                    _ => new FixedWindowRateLimiterOptions
                    {
                        Window = TimeSpan.FromMinutes(1),
                        PermitLimit = permitLimit,
                        QueueLimit = 0,
                        AutoReplenishment = true
                    });
            });

            options.AddPolicy("i2p-auth", httpContext =>
            {
                var partitionKey = httpContext.Connection.RemoteIpAddress?.ToString() ?? "anon";
                return RateLimitPartition.GetFixedWindowLimiter(
                    partitionKey,
                    _ => new FixedWindowRateLimiterOptions
                    {
                        Window = TimeSpan.FromMinutes(1),
                        PermitLimit = authPermitLimit,
                        QueueLimit = 0,
                        AutoReplenishment = true
                    });
            });

            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
        });

        builder.Services.AddOpenTelemetry()
            .ConfigureResource(r => r.AddService("Platform.I2P"))
            .WithTracing(t => t
                .AddAspNetCoreInstrumentation()
                .AddHttpClientInstrumentation()
                .AddOtlpExporter())
            .WithMetrics(m => m
                .AddAspNetCoreInstrumentation()
                .AddHttpClientInstrumentation()
                .AddMeter(OutboxMetrics.MeterName)
                .AddOtlpExporter());

        var app = builder.Build();

        app.UseMiddleware<CorrelationIdMiddleware>();

        // RFC 9457 global error handling — must come after CorrelationIdMiddleware so the
        // correlationId header is already set when the exception handler writes the response (I2P-171).
        app.UseExceptionHandler();

        app.UseSerilogRequestLogging();

        app.UseHttpsRedirection();

        // OpenAPI/Scalar are Development-only (no anonymous API map in Production/QA).
        if (app.Environment.IsDevelopment())
        {
            app.UseI2POpenApi();
        }

        app.UseRateLimiter();
        app.UseAuthentication();
        app.UseAuthorization();

        // Liveness/readiness are unauthenticated so the reverse proxy can health-check before cutover (PR §9).
        app.MapGet("/health/live", () => Results.Ok(new { status = "Healthy" })).AllowAnonymous();
        app.MapHealthChecks("/health/ready", new HealthCheckOptions
        {
            Predicate = check => check.Tags.Contains("ready"),
            // Machine-readable JSON without secrets/connection strings (I2P-170).
            ResponseWriter = WriteReadinessResponseAsync
        }).AllowAnonymous();

        // Minimal APIs — each endpoint group sets its own authorization policy
        app.MapI2PEndpoints();

        if (app.Configuration.GetValue("Database:ApplyMigrationsOnStartup", false))
        {
            using var scope = app.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<I2PDbContext>();
            db.Database.Migrate();
            // Seed system roles and permissions idempotently after every migration (I2P-163 / I2P-79).
            await RoleSeed.EnsureSystemRolesAsync(db);

            // Seed first admin user (I2P-175) + Development-only test users
            var config = scope.ServiceProvider.GetRequiredService<IConfiguration>();
            var env = scope.ServiceProvider.GetRequiredService<Microsoft.Extensions.Hosting.IHostEnvironment>();
            var seedLogger = scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("UserSeed");
            await UserSeed.EnsureFirstAdminAsync(db, config, env, seedLogger);
            await UserSeed.EnsureDevelopmentUsersAsync(db, config, env, seedLogger);

            // Seed Executive Dashboard module (I2P-166)
            var moduleLogger = scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("ModuleSeed");
            await ModuleSeed.EnsureExecutiveDashboardAsync(db, config, env, moduleLogger);
        }

        await app.RunAsync();
    }

    private static void ConfigureAuthentication(WebApplicationBuilder builder)
    {
        var authority = builder.Configuration["Auth:Authority"];
        var signingKey = builder.Configuration["Auth:JwtSigningKey"];
        var isDevelopment = builder.Environment.IsDevelopment();

        if (!string.IsNullOrWhiteSpace(authority))
        {
            // External IdP (Entra ID / Duende)
            var authBuilder = builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme);

            authBuilder.AddJwtBearer(options =>
            {
                options.Authority = authority;
                options.Audience = builder.Configuration["Auth:Audience"];
                options.RequireHttpsMetadata = builder.Configuration.GetValue("Auth:RequireHttpsMetadata", true);
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidateAudience = true,
                    ValidateLifetime = true,
                    ValidateIssuerSigningKey = true,
                    NameClaimType = I2PAuthPolicies.ClaimTypes.Subject,
                    RoleClaimType = System.Security.Claims.ClaimTypes.Role
                };
            });

            // Also accept locally-issued JWTs when JwtSigningKey is configured alongside Authority
            if (!string.IsNullOrWhiteSpace(signingKey))
            {
                authBuilder.AddJwtBearer("LocalJwt", options =>
                {
                    options.TokenValidationParameters = new TokenValidationParameters
                    {
                        ValidateIssuer = true,
                        ValidIssuer = "platform-i2p-local",
                        ValidateAudience = true,
                        ValidAudience = builder.Configuration["Auth:Audience"] ?? "platform-i2p",
                        ValidateLifetime = true,
                        ValidateIssuerSigningKey = true,
                        IssuerSigningKey = new SymmetricSecurityKey(
                            Encoding.UTF8.GetBytes(signingKey)),
                        NameClaimType = I2PAuthPolicies.ClaimTypes.Subject,
                        RoleClaimType = System.Security.Claims.ClaimTypes.Role
                    };
                });
            }

            return;
        }

        // No Authority — transitional local JWT only when explicitly opted in outside Development.
        var allowLocalPasswordAuth = builder.Configuration.GetValue("Auth:AllowLocalPasswordAuth", false);
        if (!string.IsNullOrWhiteSpace(signingKey) && !isDevelopment && allowLocalPasswordAuth)
        {
            builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
                .AddJwtBearer(options =>
                {
                    options.TokenValidationParameters = new TokenValidationParameters
                    {
                        ValidateIssuer = true,
                        ValidIssuer = "platform-i2p-local",
                        ValidateAudience = true,
                        ValidAudience = builder.Configuration["Auth:Audience"] ?? "platform-i2p",
                        ValidateLifetime = true,
                        ValidateIssuerSigningKey = true,
                        IssuerSigningKey = new SymmetricSecurityKey(
                            Encoding.UTF8.GetBytes(signingKey)),
                        NameClaimType = I2PAuthPolicies.ClaimTypes.Subject,
                        RoleClaimType = System.Security.Claims.ClaimTypes.Role
                    };
                });
            return;
        }

        if (!isDevelopment)
        {
            throw new InvalidOperationException(
                "Auth:Authority is required outside Development. For transitional local JWT only, set Auth:AllowLocalPasswordAuth=true and Auth:JwtSigningKey.");
        }

        // Development: accept DevBearer shared secret OR locally issued platform JWTs (UI login).
        // Policy scheme selects by token shape so /platform/auth/login tokens authorize API calls.
        const string smartScheme = "Smart";
        var devAuthBuilder = builder.Services.AddAuthentication(options =>
            {
                options.DefaultAuthenticateScheme = smartScheme;
                options.DefaultChallengeScheme = smartScheme;
            })
            .AddPolicyScheme(smartScheme, "DevBearer or local JWT", options =>
            {
                options.ForwardDefaultSelector = context =>
                {
                    var header = context.Request.Headers.Authorization.ToString();
                    if (!header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
                    {
                        return "DevBearer";
                    }

                    var token = header["Bearer ".Length..].Trim();
                    var config = context.RequestServices.GetRequiredService<IConfiguration>();
                    var jwtKey = config["Auth:JwtSigningKey"];
                    // Prefer local JWT when a signing key is configured and the credential is a compact JWT
                    // (three Base64url segments). Otherwise use the Development shared-secret DevBearer.
                    if (!string.IsNullOrWhiteSpace(jwtKey)
                        && token.StartsWith("eyJ", StringComparison.Ordinal)
                        && token.Split('.', StringSplitOptions.None).Length == 3)
                    {
                        return JwtBearerDefaults.AuthenticationScheme;
                    }

                    return "DevBearer";
                };
            })
            .AddScheme<AuthenticationSchemeOptions, DevBearerAuthenticationHandler>(
                "DevBearer",
                _ => { });

        // Always register JwtBearer in Development so test hosts can override Auth:JwtSigningKey
        // after Program captures configuration. The signing key is resolved per-request below.
        if (!string.IsNullOrWhiteSpace(signingKey) || isDevelopment)
        {
            devAuthBuilder.AddJwtBearer(JwtBearerDefaults.AuthenticationScheme, options =>
            {
                options.MapInboundClaims = false;
                options.IncludeErrorDetails = true;
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidIssuer = "platform-i2p-local",
                    ValidateAudience = true,
                    ValidAudience = "platform-i2p",
                    ValidateLifetime = true,
                    ValidateIssuerSigningKey = true,
                    NameClaimType = I2PAuthPolicies.ClaimTypes.Subject,
                    RoleClaimType = "role"
                };
                options.Events = new JwtBearerEvents
                {
                    OnMessageReceived = context =>
                    {
                        var config = context.HttpContext.RequestServices.GetRequiredService<IConfiguration>();
                        var key = config["Auth:JwtSigningKey"];
                        if (string.IsNullOrWhiteSpace(key))
                        {
                            context.NoResult();
                            return Task.CompletedTask;
                        }

                        context.Options.TokenValidationParameters.IssuerSigningKey =
                            new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key));
                        context.Options.TokenValidationParameters.ValidAudience =
                            string.IsNullOrWhiteSpace(config["Auth:Audience"])
                                ? "platform-i2p"
                                : config["Auth:Audience"]!;
                        return Task.CompletedTask;
                    },
                    OnAuthenticationFailed = context =>
                    {
                        var logger = context.HttpContext.RequestServices
                            .GetRequiredService<ILoggerFactory>()
                            .CreateLogger("LocalJwt");
                        logger.LogWarning(context.Exception, "Local JWT authentication failed");
                        return Task.CompletedTask;
                    }
                };
            });
        }
    }

    private static void ConfigureAuthorization(IServiceCollection services)
    {
        services.AddAuthorization(options =>
        {
            // Deny by default: every endpoint must AllowAnonymous or RequireAuthorization.
            options.FallbackPolicy = new AuthorizationPolicyBuilder()
                .RequireAuthenticatedUser()
                .Build();

            options.AddPolicy(I2PAuthPolicies.Reader, policy =>
                policy.RequireRole(
                    I2PAuthPolicies.Roles.Reader,
                    I2PAuthPolicies.Roles.Operator,
                    I2PAuthPolicies.Roles.Admin,
                    I2PAuthPolicies.Roles.Administrator));

            options.AddPolicy(I2PAuthPolicies.Operator, policy =>
                policy.RequireRole(
                    I2PAuthPolicies.Roles.Operator,
                    I2PAuthPolicies.Roles.Admin,
                    I2PAuthPolicies.Roles.Administrator));

            options.AddPolicy(I2PAuthPolicies.Admin, policy =>
                policy.RequireRole(
                    I2PAuthPolicies.Roles.Admin,
                    I2PAuthPolicies.Roles.Administrator));

            // Sprint-1 mapping: Reader/Operator/Admin roles OR a fine-grained permission claim (I2P-165).
            options.AddPolicy(I2PAuthPolicies.HealthRead, policy =>
                policy.RequireAuthenticatedUser().RequireAssertion(ctx =>
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Reader) ||
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Operator) ||
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Admin) ||
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Administrator) ||
                    ctx.User.HasClaim(
                        I2PAuthPolicies.ClaimTypes.Permission,
                        I2PAuthPolicies.Permissions.HealthRead)));

            // Permission-based policies (I2P-164)
            AddPermissionPolicy(options, I2PAuthPolicies.UsersManage, I2PAuthPolicies.Permissions.UsersManage);
            AddPermissionPolicy(options, I2PAuthPolicies.RolesManage, I2PAuthPolicies.Permissions.RolesManage);
            AddPermissionPolicy(options, I2PAuthPolicies.PermissionsManage, I2PAuthPolicies.Permissions.PermissionsManage);
            AddPermissionPolicy(options, I2PAuthPolicies.ModulesManage, I2PAuthPolicies.Permissions.ModulesManage);
            AddPermissionPolicy(options, I2PAuthPolicies.ConfigurationRead, I2PAuthPolicies.Permissions.ConfigurationRead);
            AddPermissionPolicy(options, I2PAuthPolicies.AuditRead, I2PAuthPolicies.Permissions.AuditRead);

            // API connector catalog: Reader+ can browse; Admin/Administrator (or Manage claim) can import.
            // Mirrors HealthRead so DevBearer role claims work without permission claims.
            options.AddPolicy(I2PAuthPolicies.ConnectorsRead, policy =>
                policy.RequireAuthenticatedUser().RequireAssertion(ctx =>
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Reader) ||
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Operator) ||
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Admin) ||
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Administrator) ||
                    ctx.User.HasClaim(
                        I2PAuthPolicies.ClaimTypes.Permission,
                        I2PAuthPolicies.Permissions.ConnectorsRead)));

            AddPermissionPolicy(
                options,
                I2PAuthPolicies.ConnectorsManage,
                I2PAuthPolicies.Permissions.ConnectorsManage);

            AddPermissionPolicy(
                options,
                I2PAuthPolicies.ConnectorsApprove,
                I2PAuthPolicies.Permissions.ConnectorsApprove);

            // Test/mapping preview: Operator+ or Manage / Integration.Operate claim.
            options.AddPolicy(I2PAuthPolicies.ConnectorsTest, policy =>
                policy.RequireAuthenticatedUser().RequireAssertion(ctx =>
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Operator) ||
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Admin) ||
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Administrator) ||
                    ctx.User.HasClaim(
                        I2PAuthPolicies.ClaimTypes.Permission,
                        I2PAuthPolicies.Permissions.ConnectorsManage) ||
                    ctx.User.HasClaim(
                        I2PAuthPolicies.ClaimTypes.Permission,
                        I2PAuthPolicies.Permissions.IntegrationOperate)));

            // Activate: Approve or Manage (Admin roles included via those permission policies' roles).
            options.AddPolicy(I2PAuthPolicies.ConnectorsActivate, policy =>
                policy.RequireAuthenticatedUser().RequireAssertion(ctx =>
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Admin) ||
                    ctx.User.IsInRole(I2PAuthPolicies.Roles.Administrator) ||
                    ctx.User.HasClaim(
                        I2PAuthPolicies.ClaimTypes.Permission,
                        I2PAuthPolicies.Permissions.ConnectorsApprove) ||
                    ctx.User.HasClaim(
                        I2PAuthPolicies.ClaimTypes.Permission,
                        I2PAuthPolicies.Permissions.ConnectorsManage)));
        });
    }

    /// <summary>
    /// Adds a policy that requires either the Admin/Administrator role or a specific permission claim.
    /// </summary>
    private static void AddPermissionPolicy(AuthorizationOptions options, string policyName, string permissionValue)
    {
        options.AddPolicy(policyName, policy =>
            policy.RequireAuthenticatedUser().RequireAssertion(ctx =>
                ctx.User.IsInRole(I2PAuthPolicies.Roles.Admin) ||
                ctx.User.IsInRole(I2PAuthPolicies.Roles.Administrator) ||
                ctx.User.HasClaim(I2PAuthPolicies.ClaimTypes.Permission, permissionValue)));
    }

    private static string ResolveRateLimitPartition(HttpContext httpContext)
    {
        if (httpContext.User.Identity?.IsAuthenticated == true)
        {
            return httpContext.User.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value
                ?? httpContext.User.FindFirst(I2PAuthPolicies.ClaimTypes.ClientId)?.Value
                ?? httpContext.User.Identity.Name
                ?? "authenticated";
        }

        return httpContext.Connection.RemoteIpAddress?.ToString() ?? "anon";
    }

    /// <summary>
    /// Writes a machine-readable readiness health response without exposing connection strings or secrets (I2P-170).
    /// </summary>
    private static Task WriteReadinessResponseAsync(HttpContext context, HealthReport report)
    {
        context.Response.ContentType = MediaTypeNames.Application.Json;

        var payload = new
        {
            status = report.Status.ToString(),
            results = report.Entries.ToDictionary(
                e => e.Key,
                e => new
                {
                    status = e.Value.Status.ToString(),
                    description = e.Value.Description
                })
        };

        return context.Response.WriteAsync(
            JsonSerializer.Serialize(payload, new JsonSerializerOptions { WriteIndented = false }));
    }
}
