using MediatR;
using Platform.I2P.Application.Commands.UpdateFieldMapping;
using Platform.I2P.Application.Security;

namespace Platform.I2P.Api.Endpoints;

public static class FieldMappingEndpoints
{
    public const int ResponseTimeBudgetMs = 1000;

    public static RouteGroupBuilder MapFieldMappingEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/integration/mappings")
            .RequireAuthorization(I2PAuthPolicies.Admin);

        group.MapPut("/{mappingId:guid}", UpdateAsync);

        return api;
    }

    private static async Task<IResult> UpdateAsync(
        Guid mappingId,
        UpdateFieldMappingRequest body,
        IMediator mediator,
        HttpContext httpContext,
        CancellationToken cancellationToken)
    {
        var id = await mediator.Send(
            new UpdateFieldMappingCommand(
                mappingId,
                body.SourceField,
                body.TargetField,
                body.IsRequired,
                body.TransformExpression),
            cancellationToken);
        httpContext.Response.Headers["X-Response-Time-Budget-Ms"] = ResponseTimeBudgetMs.ToString();
        return Results.Ok(new { id });
    }
}

public sealed record UpdateFieldMappingRequest(
    string SourceField,
    string TargetField,
    bool IsRequired,
    string? TransformExpression);
