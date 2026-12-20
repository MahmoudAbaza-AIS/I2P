using MediatR;
using Platform.I2P.Application.Commands.HttpApiConnectors;
using Platform.I2P.Application.Queries.HttpApiConnectors;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;

namespace Platform.I2P.Api.Endpoints;

/// <summary>
/// Runnable HTTP API connector instances (draft → approval → test → activate).
/// Browser never calls customer destinations; outbound traffic is server-side only.
/// </summary>
public static class HttpApiConnectorEndpoints
{
    public static RouteGroupBuilder MapHttpApiConnectorEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/platform/connectors/http-api-instances");

        group.MapGet(string.Empty, ListAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsRead)
            .WithName("ListHttpApiConnectors")
            .WithSummary("List HTTP API connector instance metadata (no secrets).")
            .Produces<PagedResultDto<HttpApiConnectorListItemDto>>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status401Unauthorized)
            .ProducesProblem(StatusCodes.Status403Forbidden);

        group.MapGet("/{id:guid}", GetByIdAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsRead)
            .WithName("GetHttpApiConnector")
            .WithSummary("Get HTTP API connector instance detail (secret refs only, no secret values).")
            .Produces<HttpApiConnectorDetailDto>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status404NotFound);

        group.MapPost(string.Empty, CreateDraftAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsManage)
            .WithName("CreateHttpApiConnectorDraft")
            .WithSummary("Create a draft HTTP API connector instance (no outbound call).")
            .Produces<HttpApiConnectorIdDto>(StatusCodes.Status201Created)
            .ProducesProblem(StatusCodes.Status400BadRequest);

        group.MapPut("/{id:guid}", UpdateDraftAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsManage)
            .WithName("UpdateHttpApiConnectorDraft")
            .WithSummary("Update draft fields; destination/credential/network changes invalidate approval.")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesProblem(StatusCodes.Status400BadRequest)
            .ProducesProblem(StatusCodes.Status404NotFound);

        group.MapPost("/{id:guid}/request-approval", RequestApprovalAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsManage)
            .WithName("RequestHttpApiConnectorApproval")
            .WithSummary("Move a draft instance to PendingApproval (no outbound call).")
            .Produces(StatusCodes.Status204NoContent);

        group.MapPost("/{id:guid}/approve", ApproveAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsApprove)
            .WithName("ApproveHttpApiConnector")
            .WithSummary("Approve a pending instance (records destination fingerprint; no outbound call).")
            .Produces(StatusCodes.Status204NoContent);

        group.MapPost("/{id:guid}/reject", RejectAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsApprove)
            .WithName("RejectHttpApiConnector")
            .WithSummary("Reject a pending instance back to Draft (no outbound call).")
            .Produces(StatusCodes.Status204NoContent);

        group.MapPost("/{id:guid}/test", TestAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsTest)
            .WithName("TestHttpApiConnector")
            .WithSummary("Server-side GET test against the approved destination (Approved/Active only).")
            .Produces<HttpApiConnectorTestResultDto>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status400BadRequest);

        group.MapGet("/{id:guid}/mapping-preview", MappingPreviewAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsTest)
            .WithName("GetHttpApiConnectorMappingPreview")
            .WithSummary("Return the last redacted mapping outline from a successful/failed test.")
            .Produces<HttpApiConnectorMappingPreviewDto>(StatusCodes.Status200OK);

        group.MapPost("/{id:guid}/activate", ActivateAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsActivate)
            .WithName("ActivateHttpApiConnector")
            .WithSummary("Activate an Approved instance after a successful test (no outbound call; no scheduler in v1).")
            .Produces(StatusCodes.Status204NoContent);

        group.MapPost("/{id:guid}/deactivate", DeactivateAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsManage)
            .WithName("DeactivateHttpApiConnector")
            .WithSummary("Disable an Approved or Active instance.")
            .Produces(StatusCodes.Status204NoContent);

        return api;
    }

    private static async Task<IResult> ListAsync(
        IMediator mediator,
        int page = 1,
        int pageSize = 50,
        CancellationToken cancellationToken = default)
    {
        var result = await mediator.Send(new ListHttpApiConnectorsQuery(page, pageSize), cancellationToken);
        return Results.Ok(result);
    }

    private static async Task<IResult> GetByIdAsync(
        Guid id,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var result = await mediator.Send(new GetHttpApiConnectorQuery(id), cancellationToken);
        return Results.Ok(result);
    }

    private static async Task<IResult> CreateDraftAsync(
        CreateHttpApiConnectorDraftRequest request,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var result = await mediator.Send(new CreateHttpApiConnectorDraftCommand(request), cancellationToken);
        return Results.Created(
            $"/api/v1/platform/connectors/http-api-instances/{result.Id:D}",
            result);
    }

    private static async Task<IResult> UpdateDraftAsync(
        Guid id,
        UpdateHttpApiConnectorDraftRequest request,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        await mediator.Send(new UpdateHttpApiConnectorDraftCommand(id, request), cancellationToken);
        return Results.NoContent();
    }

    private static async Task<IResult> RequestApprovalAsync(
        Guid id,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        await mediator.Send(new RequestHttpApiConnectorApprovalCommand(id), cancellationToken);
        return Results.NoContent();
    }

    private static async Task<IResult> ApproveAsync(
        Guid id,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        await mediator.Send(new ApproveHttpApiConnectorCommand(id), cancellationToken);
        return Results.NoContent();
    }

    private static async Task<IResult> RejectAsync(
        Guid id,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        await mediator.Send(new RejectHttpApiConnectorCommand(id), cancellationToken);
        return Results.NoContent();
    }

    private static async Task<IResult> TestAsync(
        Guid id,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var result = await mediator.Send(new TestHttpApiConnectorCommand(id), cancellationToken);
        return Results.Ok(result);
    }

    private static async Task<IResult> MappingPreviewAsync(
        Guid id,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var result = await mediator.Send(new GetHttpApiConnectorMappingPreviewQuery(id), cancellationToken);
        return Results.Ok(result);
    }

    private static async Task<IResult> ActivateAsync(
        Guid id,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        await mediator.Send(new ActivateHttpApiConnectorCommand(id), cancellationToken);
        return Results.NoContent();
    }

    private static async Task<IResult> DeactivateAsync(
        Guid id,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        await mediator.Send(new DeactivateHttpApiConnectorCommand(id), cancellationToken);
        return Results.NoContent();
    }
}
