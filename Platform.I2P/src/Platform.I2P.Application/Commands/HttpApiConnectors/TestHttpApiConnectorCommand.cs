using System.Collections.Concurrent;
using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;

namespace Platform.I2P.Application.Commands.HttpApiConnectors;

public sealed record TestHttpApiConnectorCommand(Guid Id) : IRequest<HttpApiConnectorTestResultDto>;

public sealed class TestHttpApiConnectorValidator : AbstractValidator<TestHttpApiConnectorCommand>
{
    public TestHttpApiConnectorValidator() => RuleFor(x => x.Id).NotEmpty();
}

/// <summary>Simple in-process per-tenant test rate limiter (fail closed when exceeded).</summary>
public sealed class HttpApiConnectorTestRateLimiter
{
    private readonly ConcurrentDictionary<string, Window> _windows = new(StringComparer.Ordinal);
    private readonly HttpApiConnectorOptions _options;

    public HttpApiConnectorTestRateLimiter(IOptions<HttpApiConnectorOptions> options) =>
        _options = options.Value;

    public void EnsureAllowed(string tenantId)
    {
        var now = DateTimeOffset.UtcNow;
        var window = _windows.AddOrUpdate(
            tenantId,
            _ => new Window(now, 1),
            (_, existing) =>
            {
                if (now - existing.StartedAtUtc >= TimeSpan.FromMinutes(1))
                {
                    return new Window(now, 1);
                }

                return existing with { Count = existing.Count + 1 };
            });

        if (window.Count > Math.Max(1, _options.MaxTestsPerTenantPerMinute))
        {
            throw new InvalidOperationException(
                $"Test rate limit exceeded ({_options.MaxTestsPerTenantPerMinute}/minute for this tenant).");
        }
    }

    private sealed record Window(DateTimeOffset StartedAtUtc, int Count);
}

public sealed class TestHttpApiConnectorHandler
    : IRequestHandler<TestHttpApiConnectorCommand, HttpApiConnectorTestResultDto>
{
    private readonly IHttpApiConnectorInstanceRepository _repository;
    private readonly IHttpApiConnector _connector;
    private readonly IAuditWriter _audit;
    private readonly IUnitOfWork _uow;
    private readonly ICurrentUserContext _user;
    private readonly HttpApiConnectorTestRateLimiter _rateLimiter;
    private readonly ILogger<TestHttpApiConnectorHandler> _logger;

    public TestHttpApiConnectorHandler(
        IHttpApiConnectorInstanceRepository repository,
        IHttpApiConnector connector,
        IAuditWriter audit,
        IUnitOfWork uow,
        ICurrentUserContext user,
        HttpApiConnectorTestRateLimiter rateLimiter,
        ILogger<TestHttpApiConnectorHandler> logger)
    {
        _repository = repository;
        _connector = connector;
        _audit = audit;
        _uow = uow;
        _user = user;
        _rateLimiter = rateLimiter;
        _logger = logger;
    }

    public async Task<HttpApiConnectorTestResultDto> Handle(
        TestHttpApiConnectorCommand command,
        CancellationToken cancellationToken)
    {
        _rateLimiter.EnsureAllowed(_user.TenantId);

        var instance = await _repository.GetByIdForTenantAsync(command.Id, _user.TenantId, cancellationToken)
            ?? throw new KeyNotFoundException($"HTTP API connector instance '{command.Id}' was not found.");

        if (!instance.CanExecuteOutbound)
        {
            throw new InvalidOperationException(
                "Test requires an Approved or Active instance with a valid approval. Drafts and pending approvals cannot trigger outbound calls.");
        }

        var result = await _connector.TestGetAsync(instance, cancellationToken);
        instance.RecordTestResult(
            result.StatusCode,
            result.ContentType,
            result.MappingOutline,
            result.Succeeded);
        await _repository.UpdateAsync(instance, cancellationToken);

        try
        {
            await _audit.WriteAsync(new AuditEvent(
                "HttpApiConnectorTested",
                _user.Subject,
                $"Test completed for '{instance.Name}' with HTTP {result.StatusCode} (succeeded={result.Succeeded}).",
                Target: instance.Id.ToString("D"),
                Result: result.Succeeded ? "Success" : "Failure"), cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Audit failed after test for {Id}", instance.Id);
        }

        await _uow.SaveChangesAsync(cancellationToken);

        return new HttpApiConnectorTestResultDto(
            instance.Id,
            result.StatusCode,
            result.ContentType,
            result.ResponseBytes,
            result.MappingOutline,
            result.Succeeded,
            result.Message);
    }
}
