using System.Diagnostics;
using MediatR;
using Platform.I2P.Application.Queries.GetIntegrationHealth;
using Platform.I2P.Application.Security;

namespace Platform.I2P.Api.Endpoints;

public static class IntegrationHealthEndpoints
{
    public const int ResponseTimeBudgetMs = 2000;

    public static RouteGroupBuilder MapIntegrationHealthEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/integration/health")
            .RequireAuthorization(I2PAuthPolicies.Reader);

        group.MapGet(string.Empty, GetAsync);

        return api;
    }

    private static async Task<IResult> GetAsync(
        IMediator mediator,
        ILoggerFactory loggerFactory,
        HttpContext httpContext,
        CancellationToken cancellationToken)
    {
        var logger = loggerFactory.CreateLogger("IntegrationHealthEndpoints");
        var sw = Stopwatch.StartNew();
        var result = await mediator.Send(new GetIntegrationHealthQuery(), cancellationToken);
        sw.Stop();
        logger.LogInformation(
            "GetIntegrationHealth completed in {ElapsedMs}ms (budget {BudgetMs}ms)",
            sw.ElapsedMilliseconds,
            ResponseTimeBudgetMs);
        httpContext.Response.Headers["X-Response-Time-Budget-Ms"] = ResponseTimeBudgetMs.ToString();
        return Results.Ok(result);
    }
}
