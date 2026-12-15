using System.Diagnostics;
using MediatR;
using Platform.I2P.Application.Commands.SyncErpPurchaseOrder;
using Platform.I2P.Application.Queries.GetExchangeHistory;
using Platform.I2P.Application.Security;

namespace Platform.I2P.Api.Endpoints;

public static class SyncEndpoints
{
    public const int ResponseTimeBudgetMs = 5000;

    public static RouteGroupBuilder MapSyncEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/integration/sync");

        group.MapPost("/erp/purchase-orders", SyncErpPurchaseOrdersAsync)
            .RequireAuthorization(I2PAuthPolicies.Operator);

        group.MapGet("/exchanges", GetExchangeHistoryAsync)
            .RequireAuthorization(I2PAuthPolicies.Reader);

        return api;
    }

    private static async Task<IResult> SyncErpPurchaseOrdersAsync(
        SyncErpRequest body,
        IMediator mediator,
        ILoggerFactory loggerFactory,
        HttpContext httpContext,
        CancellationToken cancellationToken)
    {
        var logger = loggerFactory.CreateLogger("SyncEndpoints");
        var sw = Stopwatch.StartNew();
        var result = await mediator.Send(
            new SyncErpPurchaseOrderCommand(body.EndpointId, body.PurchaseOrderNumber),
            cancellationToken);
        sw.Stop();
        logger.LogInformation(
            "SyncErpPurchaseOrders completed in {ElapsedMs}ms (budget {BudgetMs}ms)",
            sw.ElapsedMilliseconds,
            ResponseTimeBudgetMs);
        httpContext.Response.Headers["X-Response-Time-Budget-Ms"] = ResponseTimeBudgetMs.ToString();
        return Results.Ok(result);
    }

    private static async Task<IResult> GetExchangeHistoryAsync(
        IMediator mediator,
        int page = 1,
        int pageSize = 50,
        CancellationToken cancellationToken = default)
    {
        var result = await mediator.Send(new GetExchangeHistoryQuery(page, pageSize), cancellationToken);
        return Results.Ok(result);
    }
}

public sealed record SyncErpRequest(
    Guid EndpointId,
    string? PurchaseOrderNumber = null);
