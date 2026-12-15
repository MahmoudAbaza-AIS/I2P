using System.Net;
using System.Net.Http.Headers;
using FluentAssertions;
using Platform.I2P.Api.Middleware;

namespace Platform.I2P.Api.Tests;

/// <summary>
/// Tests for the correlation-ID validation policy (I2P-105).
/// Policy: missing or invalid inbound IDs are replaced with a fresh Guid "N" string;
/// the request is never rejected; the generated ID is returned in X-Correlation-ID.
/// </summary>
public sealed class CorrelationIdPolicyTests : IClassFixture<DevBearerApiFactory>
{
    private readonly DevBearerApiFactory _factory;

    public CorrelationIdPolicyTests(DevBearerApiFactory factory) => _factory = factory;

    // ── IsValid unit tests ────────────────────────────────────────────────────

    [Theory]
    [InlineData("abc123",              true)]
    [InlineData("abc-123_XYZ",         true)]
    [InlineData("a",                   true)]
    [InlineData("",                    false)]
    [InlineData("bad id with spaces!!!", false)]
    [InlineData("contains spaces",     false)]
    [InlineData("special@chars!",      false)]
    [InlineData("injection<script>",   false)]
    [InlineData(null,                  false)]
    public void IsValid_ReturnsExpected(string? value, bool expected)
    {
        CorrelationIdMiddleware.IsValid(value).Should().Be(expected);
    }

    [Fact]
    public void IsValid_ValidBoundary128Chars()
    {
        var valid128 = new string('a', 128);
        CorrelationIdMiddleware.IsValid(valid128).Should().BeTrue("128 chars is the allowed maximum");
    }

    [Fact]
    public void IsValid_RejectsOver128Chars()
    {
        var longId = new string('a', 129);
        CorrelationIdMiddleware.IsValid(longId).Should().BeFalse("129 chars exceeds the 128 limit");
    }

    // ── Integration: invalid ID → generated ID returned ──────────────────────

    [Fact]
    public async Task InvalidCorrelationId_IsReplacedWithGeneratedGuid()
    {
        var client = _factory.CreateClient();
        // Invalid: contains spaces and special chars
        client.DefaultRequestHeaders.Add(CorrelationIdMiddleware.HeaderName, "bad id with spaces!!!");

        var response = await client.GetAsync("/health/live");

        response.Headers.TryGetValues(CorrelationIdMiddleware.HeaderName, out var values)
            .Should().BeTrue("X-Correlation-ID response header must always be present");

        var returnedId = values!.First();
        returnedId.Should().NotBe("bad id with spaces!!!", "invalid ID must not be echoed back");
        CorrelationIdMiddleware.IsValid(returnedId).Should().BeTrue(
            "the generated replacement must itself be valid");
    }

    [Fact]
    public async Task MissingCorrelationId_IsReplacedWithGeneratedGuid()
    {
        var client = _factory.CreateClient();
        // No X-Correlation-ID header sent

        var response = await client.GetAsync("/health/live");

        response.Headers.TryGetValues(CorrelationIdMiddleware.HeaderName, out var values)
            .Should().BeTrue();

        var returnedId = values!.First();
        CorrelationIdMiddleware.IsValid(returnedId).Should().BeTrue(
            "generated replacement must be a valid correlation ID");

        // Should be a 32-char hex Guid ("N" format)
        returnedId.Should().MatchRegex(@"^[a-f0-9]{32}$",
            "NewGuid().ToString(\"N\") produces 32 lowercase hex chars");
    }

    [Fact]
    public async Task ValidCorrelationId_IsEchoedBack()
    {
        var client = _factory.CreateClient();
        var validId = "valid-id-123_ABC";
        client.DefaultRequestHeaders.Add(CorrelationIdMiddleware.HeaderName, validId);

        var response = await client.GetAsync("/health/live");

        response.Headers.TryGetValues(CorrelationIdMiddleware.HeaderName, out var values)
            .Should().BeTrue();
        values!.First().Should().Be(validId, "valid inbound ID must be echoed unchanged");
    }

    [Fact]
    public async Task RequestIsNeverRejectedForInvalidCorrelationId()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Add(CorrelationIdMiddleware.HeaderName, "BAD ID!!!@#$");

        // Any non-401/403 status is acceptable (the middleware must not reject the request)
        var response = await client.GetAsync("/health/live");

        // /health/live is public — expect 200
        response.StatusCode.Should().Be(HttpStatusCode.OK,
            "invalid correlation ID must never cause the request to be rejected");
    }

    [Fact]
    public async Task CorrelationId_AlwaysPresentInErrorResponses()
    {
        var client = _factory.CreateClient();
        // No auth → 401, but X-Correlation-ID must still be present (set before auth)
        client.DefaultRequestHeaders.Add(CorrelationIdMiddleware.HeaderName, "bad id!!!!");

        var response = await client.GetAsync("/api/v1/integration/sync/exchanges");

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        response.Headers.TryGetValues(CorrelationIdMiddleware.HeaderName, out var values)
            .Should().BeTrue("correlation ID header must be on every response, even errors");
        CorrelationIdMiddleware.IsValid(values!.First()).Should().BeTrue();
    }
}
