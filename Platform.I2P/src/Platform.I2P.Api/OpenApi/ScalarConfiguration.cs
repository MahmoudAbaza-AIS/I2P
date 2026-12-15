using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.OpenApi;
using Scalar.AspNetCore;

namespace Platform.I2P.Api.OpenApi;

/// <summary>
/// OpenAPI configuration for .NET 10 built-in document generation (FR-API-008/019).
/// Scalar UI is available in all environments for API documentation and testing.
/// Spec is served at /openapi/v1.json and displayed via Scalar at /scalar.
/// Uses Scalar's built-in Mars theme for professional dark appearance.
/// </summary>
public static class ScalarConfiguration
{
    public const string BearerSchemeName = "Bearer";

    private static readonly HashSet<string> AnonymousAuthPaths = new(StringComparer.OrdinalIgnoreCase)
    {
        "/api/v1/platform/auth/login",
        "/api/v1/platform/auth/token",
        "/api/v1/platform/auth/logout",
    };

    private const string LoginExampleJson =
        """{"username":"admin","password":"<set-via-Platform__FirstAdmin__Password>"}""";

    private const string ModuleTokenExampleJson =
        """{"clientId":"executive-dashboard","clientSecret":"<set-via-Modules__ExecutiveDashboard__ClientSecret>"}""";

    public static IServiceCollection AddI2POpenApi(this IServiceCollection services)
    {
        services.AddOpenApi("v1", options =>
        {
            options.AddDocumentTransformer((document, _, _) =>
            {
                document.Info ??= new OpenApiInfo();
                document.Info.Title = "Platform I2P API";
                document.Info.Version = "v1";
                document.Info.Description =
                    """
                    Integration-to-Platform module API v1.

                    **Scalar auth (local JWT)**
                    1. Call `POST /api/v1/platform/auth/login` (example body is pre-filled).
                    2. Copy `accessToken` from the response.
                    3. Open **Authentication** → select **Bearer** → paste the token (no `Bearer ` prefix).
                    4. Other endpoints will send `Authorization: Bearer &lt;token&gt;`.

                    Response-time budget: health 2000ms; sync 5000ms (IMP-PLAN-001 §5).
                    """;
                document.Info.Contact = new OpenApiContact
                {
                    Name = "Platform I2P Team",
                    Email = "support@platform-i2p.local"
                };
                document.Info.License = new OpenApiLicense
                {
                    Name = "Internal Use Only"
                };

                // Empty server URL => Scalar uses the current origin and joins paths without
                // producing https://host//api/... (trailing-slash / leading-slash double join).
                document.Servers =
                [
                    new OpenApiServer { Url = string.Empty }
                ];

                ApplyBearerSecurity(document);
                ApplyAuthRequestBodies(document);

                return Task.CompletedTask;
            });
        });

        return services;
    }

    public static WebApplication UseI2POpenApi(this WebApplication app)
    {
        // Canonical OpenAPI document.
        app.MapOpenApi("/openapi/{documentName}.json").AllowAnonymous();

        // Scalar 3.x embeds sources as a *relative* URL ("openapi/v1.json"). From /scalar/v1
        // the browser requests /scalar/openapi/v1.json — mirror the document there so initialize()
        // can load the spec (otherwise createApiReference fails).
        app.MapOpenApi("/scalar/openapi/{documentName}.json").AllowAnonymous();

        app.MapScalarApiReference(options =>
        {
            options.WithTitle("Platform I2P API");
            options.WithTheme(ScalarTheme.Mars);
            options.WithDefaultHttpClient(ScalarTarget.CSharp, ScalarClient.HttpClient);
            options.WithOpenApiRoutePattern("./openapi/{documentName}.json");
            options.AddDocument(
                documentName: "v1",
                title: "Platform I2P API",
                isDefault: true);

            // Raw JSON editor is always visible for POST bodies (Scalar form view can look "empty").
            options.WithDefaultRequestBodyView(ScalarRequestBodyView.Raw);
            options.WithMaxVisibleRequestBodyProperties(0);

            // Prefer Bearer JWT so Test Request attaches the token entered under Authentication.
            // Do NOT inject HeadContent scripts — they break Scalar's HTML bootstrap.
            options.AddPreferredSecuritySchemes(BearerSchemeName);
            options.AddHttpAuthentication(BearerSchemeName, scheme =>
            {
                // Leave token empty; user pastes accessToken from /login.
                scheme.Token = string.Empty;
            });
            options.EnablePersistentAuthentication();
        }).AllowAnonymous();

        return app;
    }

    /// <summary>
    /// Registers HTTP Bearer JWT and requires it on every operation except anonymous auth routes.
    /// </summary>
    private static void ApplyBearerSecurity(OpenApiDocument document)
    {
        document.Components ??= new OpenApiComponents();
        document.Components.SecuritySchemes ??= new Dictionary<string, IOpenApiSecurityScheme>(StringComparer.Ordinal);

        document.Components.SecuritySchemes[BearerSchemeName] = new OpenApiSecurityScheme
        {
            Type = SecuritySchemeType.Http,
            Scheme = "bearer",
            BearerFormat = "JWT",
            Description =
                "JWT from POST /api/v1/platform/auth/login (field `accessToken`). Paste the raw token without the `Bearer ` prefix.",
        };

        var bearerRequirement = new OpenApiSecurityRequirement
        {
            [new OpenApiSecuritySchemeReference(BearerSchemeName, document)] = []
        };

        document.Security =
        [
            bearerRequirement
        ];

        if (document.Paths is null)
        {
            return;
        }

        foreach (var (path, pathItem) in document.Paths)
        {
            if (pathItem.Operations is null)
            {
                continue;
            }

            var isAnonymousAuth = AnonymousAuthPaths.Contains(path);

            foreach (var operation in pathItem.Operations.Values)
            {
                if (isAnonymousAuth)
                {
                    // Empty array overrides document-level security (no Authorization required).
                    operation.Security = [];
                }
                else
                {
                    operation.Security ??= [];
                    if (operation.Security.Count == 0)
                    {
                        operation.Security.Add(bearerRequirement);
                    }
                }
            }
        }
    }

    /// <summary>
    /// Ensure auth POSTs expose an inline JSON body + example so Scalar's Test Request shows
    /// a usable Request Body editor (not query params, not an empty pane).
    /// </summary>
    private static void ApplyAuthRequestBodies(OpenApiDocument document)
    {
        ReplaceJsonBody(
            document,
            "/api/v1/platform/auth/login",
            schemaName: "LoginRequest",
            requiredProperties: ["username", "password"],
            properties: new Dictionary<string, OpenApiSchema>(StringComparer.Ordinal)
            {
                ["username"] = new OpenApiSchema { Type = JsonSchemaType.String, Examples = ["admin"] },
                ["password"] = new OpenApiSchema { Type = JsonSchemaType.String, Format = "password", Examples = ["<local-dev-password>"] },
            },
            exampleName: "dev-admin",
            exampleJson: LoginExampleJson);

        ReplaceJsonBody(
            document,
            "/api/v1/platform/auth/token",
            schemaName: "ModuleTokenRequest",
            requiredProperties: ["clientId", "clientSecret"],
            properties: new Dictionary<string, OpenApiSchema>(StringComparer.Ordinal)
            {
                ["clientId"] = new OpenApiSchema { Type = JsonSchemaType.String, Examples = ["executive-dashboard"] },
                ["clientSecret"] = new OpenApiSchema { Type = JsonSchemaType.String, Format = "password", Examples = ["<module-client-secret>"] },
            },
            exampleName: "dev-module",
            exampleJson: ModuleTokenExampleJson);
    }

    private static void ReplaceJsonBody(
        OpenApiDocument document,
        string path,
        string schemaName,
        string[] requiredProperties,
        Dictionary<string, OpenApiSchema> properties,
        string exampleName,
        string exampleJson)
    {
        if (document.Paths is null
            || !document.Paths.TryGetValue(path, out var pathItem)
            || pathItem.Operations is null
            || !pathItem.Operations.TryGetValue(HttpMethod.Post, out var operation))
        {
            return;
        }

        // Drop any mistaken query/path parameters for credentials (older OpenAPI inference).
        if (operation.Parameters is { Count: > 0 })
        {
            var credentialNames = new HashSet<string>(requiredProperties, StringComparer.OrdinalIgnoreCase);
            for (var i = operation.Parameters.Count - 1; i >= 0; i--)
            {
                var name = operation.Parameters[i].Name;
                if (name is not null && credentialNames.Contains(name))
                {
                    operation.Parameters.RemoveAt(i);
                }
            }
        }

        var inlineSchema = new OpenApiSchema
        {
            Type = JsonSchemaType.Object,
            Required = new HashSet<string>(requiredProperties, StringComparer.Ordinal),
            Properties = properties.ToDictionary(
                static kv => kv.Key,
                static kv => (IOpenApiSchema)kv.Value,
                StringComparer.Ordinal),
            Examples = [JsonNode.Parse(exampleJson)!],
        };

        document.Components ??= new OpenApiComponents();
        document.Components.Schemas ??= new Dictionary<string, IOpenApiSchema>(StringComparer.Ordinal);
        document.Components.Schemas[schemaName] = inlineSchema;

        var exampleNode = JsonNode.Parse(exampleJson)!;
        var media = new OpenApiMediaType
        {
            Schema = inlineSchema,
            Examples = new Dictionary<string, IOpenApiExample>(StringComparer.Ordinal)
            {
                [exampleName] = new OpenApiExample
                {
                    Summary = "Development sample",
                    Value = exampleNode,
                },
            },
        };

#pragma warning disable CS0618
        media.Example = exampleNode;
#pragma warning restore CS0618

        operation.RequestBody = new OpenApiRequestBody
        {
            Required = true,
            Content = new Dictionary<string, OpenApiMediaType>(StringComparer.Ordinal)
            {
                ["application/json"] = media,
            },
        };
    }
}
