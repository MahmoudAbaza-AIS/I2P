using MediatR;
using Microsoft.AspNetCore.Mvc;
using Platform.I2P.Application.Commands.ImportApiConnector;
using Platform.I2P.Application.Queries.GetApiConnector;
using Platform.I2P.Application.Queries.ListApiConnectors;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;

namespace Platform.I2P.Api.Endpoints;

/// <summary>
/// Platform-managed OpenAPI catalog (import + inspection). Not executable connectors.
/// Remove real credentials and sensitive examples before uploading definitions.
/// </summary>
public static class ApiConnectorsEndpoints
{
    public static RouteGroupBuilder MapApiConnectorsEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/platform/connectors/api");

        group.MapGet(string.Empty, ListAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsRead)
            .WithName("ListApiConnectors")
            .WithSummary("List API connector catalog metadata (no raw definitions).")
            .Produces<PagedResultDto<ApiConnectorListItemDto>>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status401Unauthorized)
            .ProducesProblem(StatusCodes.Status403Forbidden);

        group.MapGet("/{id:guid}", GetByIdAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsRead)
            .WithName("GetApiConnector")
            .WithSummary("Get API connector metadata and operation inventory (no raw definition).")
            .Produces<ApiConnectorDetailDto>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status401Unauthorized)
            .ProducesProblem(StatusCodes.Status403Forbidden);

        // 1 MiB definition + multipart overhead; application validator also enforces MaxUploadBytes.
        group.MapPost(string.Empty, ImportAsync)
            .RequireAuthorization(I2PAuthPolicies.ConnectorsManage)
            .DisableAntiforgery()
            .WithMetadata(new RequestSizeLimitAttribute(2 * 1024 * 1024))
            .WithName("ImportApiConnector")
            .WithSummary("Import an OpenAPI 3.0/3.1 JSON or YAML definition into the catalog. Remove credentials before upload.")
            .Accepts<ImportApiConnectorForm>("multipart/form-data")
            .Produces<ImportApiConnectorResultDto>(StatusCodes.Status201Created)
            .ProducesProblem(StatusCodes.Status400BadRequest)
            .ProducesProblem(StatusCodes.Status401Unauthorized)
            .ProducesProblem(StatusCodes.Status403Forbidden);

        return api;
    }

    private static async Task<IResult> ListAsync(
        IMediator mediator,
        int page = 1,
        int pageSize = 50,
        CancellationToken cancellationToken = default)
    {
        var result = await mediator.Send(new ListApiConnectorsQuery(page, pageSize), cancellationToken);
        return Results.Ok(result);
    }

    private static async Task<IResult> GetByIdAsync(
        Guid id,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var result = await mediator.Send(new GetApiConnectorQuery(id), cancellationToken);
        return Results.Ok(result);
    }

    private static async Task<IResult> ImportAsync(
        [FromForm] string label,
        IFormFile file,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        if (file is null || file.Length == 0)
        {
            return Results.Problem(
                "A non-empty OpenAPI file is required (field name: file).",
                statusCode: StatusCodes.Status400BadRequest,
                title: "Validation failed");
        }

        string content;
        await using (var stream = file.OpenReadStream())
        using (var reader = new StreamReader(stream))
        {
            content = await reader.ReadToEndAsync(cancellationToken);
        }

        var result = await mediator.Send(
            new ImportApiConnectorCommand(label, file.FileName, content),
            cancellationToken);

        return Results.Created(
            $"/api/v1/platform/connectors/api/{result.Id:D}",
            result);
    }
}

/// <summary>OpenAPI metadata shape for Scalar / generated clients (multipart fields).</summary>
public sealed class ImportApiConnectorForm
{
    public string Label { get; set; } = string.Empty;
    public IFormFile? File { get; set; }
}
