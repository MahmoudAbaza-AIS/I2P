using System.Security.Claims;
using Platform.I2P.Application.Security;
using Platform.I2P.Infrastructure.Messaging;

namespace Platform.I2P.Api.Endpoints;

public static class OutboxDeadLetterEndpoints
{
    public static RouteGroupBuilder MapOutboxDeadLetterEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/integration/outbox/dead-letters")
            .RequireAuthorization(I2PAuthPolicies.Admin);

        group.MapGet(string.Empty, ListAsync);
        group.MapPost("/{id:guid}/requeue", RequeueAsync);

        return api;
    }

    private static async Task<IResult> ListAsync(
        IDeadLetterOutboxService deadLetters,
        ICurrentUserContext user,
        CancellationToken cancellationToken)
    {
        var items = await deadLetters.ListForTenantAsync(user.TenantId, cancellationToken);
        return Results.Ok(items);
    }

    private static async Task<IResult> RequeueAsync(
        Guid id,
        ClaimsPrincipal principal,
        IDeadLetterOutboxService deadLetters,
        ICurrentUserContext user,
        CancellationToken cancellationToken)
    {
        var actor = principal.FindFirst(I2PAuthPolicies.ClaimTypes.Subject)?.Value ?? "admin";
        try
        {
            await deadLetters.RequeueForTenantAsync(id, user.TenantId, actor, cancellationToken);
            return Results.NoContent();
        }
        catch (InvalidOperationException ex) when (ex.Message.Contains("was not found", StringComparison.Ordinal))
        {
            return Results.NotFound();
        }
    }
}
