namespace Platform.I2P.Api.Endpoints;

public static class EndpointRouteBuilderExtensions
{
    public static WebApplication MapI2PEndpoints(this WebApplication app)
    {
        var api = app.MapGroup("/api/v1")
            .RequireRateLimiting("i2p");

        api.MapAuthEndpoints();
        api.MapRolesEndpoints();
        api.MapUsersEndpoints();
        api.MapAccountSettingsEndpoints();
        api.MapPermissionsEndpoints();
        api.MapAuditEndpoints();
        api.MapModulesEndpoints();
        api.MapPlatformHealthEndpoints();
        api.MapApiConnectorsEndpoints();
        api.MapHttpApiConnectorEndpoints();
        api.MapConfiguredConnectorEndpoints();
        api.MapOutboxDeadLetterEndpoints();
        api.MapSyncEndpoints();
        api.MapIntegrationHealthEndpoints();
        api.MapFieldMappingEndpoints();

        return app;
    }
}
