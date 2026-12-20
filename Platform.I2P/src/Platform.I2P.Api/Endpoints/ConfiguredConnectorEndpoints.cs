using MediatR;
using Platform.I2P.Application.Commands.ConfiguredConnectors;
using Platform.I2P.Application.Queries.ConfiguredConnectors;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;

namespace Platform.I2P.Api.Endpoints;

/// <summary>
/// Connector catalog types and connector configurations created from the Connector Control Center.
/// </summary>
public static class ConfiguredConnectorEndpoints
{
    public static RouteGroupBuilder MapConfiguredConnectorEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/platform/connectors");

        group.MapGet("/types", async (IMediator mediator, CancellationToken cancellationToken) =>
            {
                var types = await mediator.Send(new ListConnectorTypesQuery(), cancellationToken);
                return Results.Ok(types);
            })
            .RequireAuthorization(I2PAuthPolicies.ConnectorsRead)
            .WithName("ListConnectorTypes")
            .WithSummary("List connector types available in the Connector Catalog.")
            .Produces<IReadOnlyList<ConnectorTypeDto>>(StatusCodes.Status200OK);

        group.MapGet("/instances", async (IMediator mediator, CancellationToken cancellationToken) =>
            {
                var items = await mediator.Send(new ListConfiguredConnectorsQuery(), cancellationToken);
                return Results.Ok(items);
            })
            .RequireAuthorization(I2PAuthPolicies.ConnectorsRead)
            .WithName("ListConfiguredConnectors")
            .WithSummary("List configured connector instances for the current tenant.")
            .Produces<IReadOnlyList<ConfiguredConnectorListItemDto>>(StatusCodes.Status200OK);

        group.MapGet("/instances/{id:guid}", async (Guid id, IMediator mediator, CancellationToken cancellationToken) =>
            {
                var item = await mediator.Send(new GetConfiguredConnectorQuery(id), cancellationToken);
                return Results.Ok(item);
            })
            .RequireAuthorization(I2PAuthPolicies.ConnectorsRead)
            .WithName("GetConfiguredConnector")
            .WithSummary("Get a configured connector instance. Credential-like parameter values are masked.")
            .Produces<ConfiguredConnectorDetailDto>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status404NotFound);

        group.MapPost("/instances", async (
                CreateConfiguredConnectorRequest request,
                IMediator mediator,
                CancellationToken cancellationToken) =>
            {
                var result = await mediator.Send(new CreateConfiguredConnectorCommand(request), cancellationToken);
                return Results.Created($"/api/v1/platform/connectors/instances/{result.Id:D}", result);
            })
            .RequireAuthorization(I2PAuthPolicies.ConnectorsManage)
            .WithName("CreateConfiguredConnector")
            .WithSummary("Save a REST API or SOAP API connector configuration.")
            .Produces<ConfiguredConnectorIdDto>(StatusCodes.Status201Created)
            .ProducesProblem(StatusCodes.Status400BadRequest)
            .ProducesProblem(StatusCodes.Status409Conflict);

        MapAction(group, "test", I2PAuthPolicies.ConnectorsTest, "Test a connector instance and report whether its endpoint responds.");
        MapAction(group, "start", I2PAuthPolicies.ConnectorsActivate, "Start (enable) a connector instance after validating its configuration.");
        MapAction(group, "stop", I2PAuthPolicies.ConnectorsManage, "Stop (disable) a connector instance.");

        return api;
    }

    private static void MapAction(RouteGroupBuilder group, string action, string policy, string summary)
    {
        group.MapPost($"/actions/{{source}}/{{id:guid}}/{action}", async (
                string source,
                Guid id,
                IMediator mediator,
                CancellationToken cancellationToken) =>
            {
                var result = await mediator.Send(new ConnectorActionCommand(source, id, action), cancellationToken);
                return Results.Ok(result);
            })
            .RequireAuthorization(policy)
            .WithName($"ConnectorAction{char.ToUpperInvariant(action[0])}{action[1..]}")
            .WithSummary(summary + " Source is configured, http-api, or catalog.")
            .Produces<ConnectorActionResultDto>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status400BadRequest)
            .ProducesProblem(StatusCodes.Status404NotFound);
    }
}
