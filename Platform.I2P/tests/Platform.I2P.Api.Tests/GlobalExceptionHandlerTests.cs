using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using FluentAssertions;

namespace Platform.I2P.Api.Tests;

/// <summary>
/// Verifies the RFC 9457 global error handler (I2P-171):
/// - 400 ValidationException → application/problem+json with errors + correlationId
/// - X-Correlation-ID header round-trip
/// </summary>
public sealed class GlobalExceptionHandlerTests : IClassFixture<DevBearerApiFactory>
{
    private readonly DevBearerApiFactory _factory;

    public GlobalExceptionHandlerTests(DevBearerApiFactory factory) => _factory = factory;

    [Fact]
    public async Task ValidationException_Returns_400_ProblemDetails_With_CorrelationId()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var correlationId = Guid.NewGuid().ToString("N");
        client.DefaultRequestHeaders.Add("X-Correlation-ID", correlationId);

        // EndpointId = Guid.Empty triggers SyncErpPurchaseOrderValidator.NotEmpty rule.
        var body = new StringContent(
            """{"endpointId":"00000000-0000-0000-0000-000000000000"}""",
            Encoding.UTF8,
            "application/json");

        var response = await client.PostAsync("/api/v1/integration/sync/erp/purchase-orders", body);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        response.Content.Headers.ContentType?.MediaType.Should()
            .Contain("application/problem+json");

        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;

        root.GetProperty("status").GetInt32().Should().Be(400);
        root.GetProperty("title").GetString().Should().NotBeNullOrWhiteSpace();
        root.TryGetProperty("correlationId", out var corrProp).Should().BeTrue();
        corrProp.GetString().Should().Be(correlationId);
        root.TryGetProperty("errors", out _).Should().BeTrue(
            "ValidationException must include errors extension");
    }

    [Fact]
    public async Task CorrelationId_Header_Is_Echoed_Back_On_Error_Response()
    {
        var client = _factory.CreateClient();
        // No auth → 401 (from auth middleware, not exception handler, but header should still be present)
        var correlationId = "test-correlation-" + Guid.NewGuid().ToString("N")[..8];
        client.DefaultRequestHeaders.Add("X-Correlation-ID", correlationId);

        var response = await client.GetAsync("/api/v1/integration/sync/exchanges");

        response.Headers.TryGetValues("X-Correlation-ID", out var values).Should().BeTrue();
        values!.Should().Contain(correlationId);
    }

    [Fact]
    public async Task ValidationException_Response_Contains_Errors_With_PropertyName()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", DevBearerApiFactory.DevToken);

        var body = new StringContent(
            """{"endpointId":"00000000-0000-0000-0000-000000000000"}""",
            Encoding.UTF8,
            "application/json");

        var response = await client.PostAsync("/api/v1/integration/sync/erp/purchase-orders", body);
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var json = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(json);

        var errors = doc.RootElement.GetProperty("errors");
        errors.GetArrayLength().Should().BeGreaterThan(0);

        var firstError = errors[0];
        firstError.TryGetProperty("propertyName", out _).Should().BeTrue();
        firstError.TryGetProperty("errorMessage", out _).Should().BeTrue();
    }
}
