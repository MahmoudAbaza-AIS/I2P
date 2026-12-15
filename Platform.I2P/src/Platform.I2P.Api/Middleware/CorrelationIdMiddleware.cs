using System.Text.RegularExpressions;
using Serilog.Context;

namespace Platform.I2P.Api.Middleware;

/// <summary>
/// Propagates or generates a correlation ID for every request (I2P-105).
///
/// Policy:
///   • A valid inbound <c>X-Correlation-ID</c> header must be non-empty, ≤ 128 characters,
///     and match <c>^[A-Za-z0-9\-_]{1,128}$</c> (alphanumeric, hyphen, underscore only).
///   • If the header is absent OR fails validation, a fresh <c>Guid.NewGuid().ToString("N")</c>
///     is generated — the request is NEVER rejected.
///   • The resolved (or generated) ID is always echoed back in the <c>X-Correlation-ID</c>
///     response header and pushed onto the Serilog log context.
/// </summary>
public sealed class CorrelationIdMiddleware
{
    public const string HeaderName = "X-Correlation-ID";

    // Valid: non-empty, ≤ 128 chars, only alphanumeric / hyphen / underscore (I2P-105).
    private static readonly Regex ValidPattern =
        new(@"^[A-Za-z0-9\-_]{1,128}$", RegexOptions.Compiled, TimeSpan.FromMilliseconds(100));

    private readonly RequestDelegate _next;

    public CorrelationIdMiddleware(RequestDelegate next) => _next = next;

    public async Task InvokeAsync(HttpContext context)
    {
        var raw = context.Request.Headers.TryGetValue(HeaderName, out var existing)
            ? existing.ToString()
            : string.Empty;

        // Replace missing or invalid ID with a fresh generated one — never reject the request.
        var correlationId = IsValid(raw) ? raw : Guid.NewGuid().ToString("N");

        context.Response.Headers[HeaderName] = correlationId;
        using (LogContext.PushProperty("CorrelationId", correlationId))
        {
            await _next(context);
        }
    }

    /// <summary>Returns <c>true</c> when <paramref name="value"/> satisfies the correlation-ID format policy.</summary>
    public static bool IsValid(string? value) =>
        !string.IsNullOrEmpty(value) && ValidPattern.IsMatch(value);
}
