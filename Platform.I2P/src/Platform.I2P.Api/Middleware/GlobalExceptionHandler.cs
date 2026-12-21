using FluentValidation;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Platform.I2P.Domain.Exceptions;

namespace Platform.I2P.Api.Middleware;

/// <summary>
/// RFC 9457-compliant global exception handler (I2P-171).
/// Maps well-known exceptions to Problem Details responses with correlationId extension.
/// No stack traces are exposed in responses.
/// </summary>
public sealed class GlobalExceptionHandler : IExceptionHandler
{
    private readonly ILogger<GlobalExceptionHandler> _logger;
    private readonly IProblemDetailsService _problemDetailsService;

    public GlobalExceptionHandler(
        ILogger<GlobalExceptionHandler> logger,
        IProblemDetailsService problemDetailsService)
    {
        _logger = logger;
        _problemDetailsService = problemDetailsService;
    }

    public async ValueTask<bool> TryHandleAsync(
        HttpContext httpContext,
        Exception exception,
        CancellationToken cancellationToken)
    {
        if (httpContext.Response.HasStarted)
            return false;

        // CorrelationIdMiddleware guarantees the response header is set before we get here.
        var correlationId = httpContext.Response.Headers.TryGetValue(CorrelationIdMiddleware.HeaderName, out var cid)
            ? cid.ToString()
            : httpContext.Request.Headers.TryGetValue(CorrelationIdMiddleware.HeaderName, out var reqCid)
                ? reqCid.ToString()
                : Guid.NewGuid().ToString("N");

        _logger.LogError(
            exception,
            "Unhandled exception {ExceptionType} at {Method} {Path}. CorrelationId: {CorrelationId}",
            exception.GetType().Name,
            httpContext.Request.Method,
            httpContext.Request.Path,
            correlationId);

        var (statusCode, title, detail, extensions) = MapException(exception);

        httpContext.Response.StatusCode = statusCode;

        extensions["correlationId"] = correlationId;

        return await _problemDetailsService.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = httpContext,
            Exception = exception,
            ProblemDetails = new ProblemDetails
            {
                Status = statusCode,
                Title = title,
                Detail = detail,
                Instance = httpContext.Request.Path,
                Extensions = extensions
            }
        });
    }

    private static (int statusCode, string title, string detail, Dictionary<string, object?> extensions) MapException(
        Exception exception)
    {
        return exception switch
        {
            ValidationException ve => (
                StatusCodes.Status400BadRequest,
                "Validation Failed",
                "One or more validation errors occurred.",
                new Dictionary<string, object?>
                {
                    ["errors"] = ve.Errors
                        .Select(e => new { e.PropertyName, e.ErrorMessage })
                        .ToArray()
                }),

            UnauthorizedAccessException => (
                StatusCodes.Status401Unauthorized,
                "Unauthorized",
                "Authentication is required to access this resource.",
                new Dictionary<string, object?>()),

            ForbiddenResourceException fe => (
                StatusCodes.Status403Forbidden,
                "Forbidden",
                fe.Message,
                fe.ResourceId is not null
                    ? new Dictionary<string, object?> { ["resourceId"] = fe.ResourceId }
                    : new Dictionary<string, object?>()),

            KeyNotFoundException => (
                StatusCodes.Status404NotFound,
                "Not Found",
                exception.Message,
                new Dictionary<string, object?>()),

            DuplicateConnectorException duplicate => (
                StatusCodes.Status409Conflict,
                "Conflict",
                duplicate.Message,
                new Dictionary<string, object?>()),

            InvalidOpenApiDefinitionException => (
                StatusCodes.Status400BadRequest,
                "Invalid OpenAPI Definition",
                exception.Message,
                new Dictionary<string, object?>()),

            InvalidOperationException ioe
                when ioe.Message.Contains("was not found", StringComparison.OrdinalIgnoreCase) => (
                StatusCodes.Status404NotFound,
                "Not Found",
                ioe.Message,
                new Dictionary<string, object?>()),

            InvalidOperationException ioe
                when ioe.Message.Contains("conflict", StringComparison.OrdinalIgnoreCase)
                     || ioe.Message.Contains("requeue", StringComparison.OrdinalIgnoreCase) => (
                StatusCodes.Status409Conflict,
                "Conflict",
                ioe.Message,
                new Dictionary<string, object?>()),

            InvalidOperationException ioe => (
                StatusCodes.Status400BadRequest,
                "Bad Request",
                ioe.Message,
                new Dictionary<string, object?>()),

            _ => (
                StatusCodes.Status500InternalServerError,
                "Internal Server Error",
                "An unexpected error occurred.",
                new Dictionary<string, object?>())
        };
    }
}
