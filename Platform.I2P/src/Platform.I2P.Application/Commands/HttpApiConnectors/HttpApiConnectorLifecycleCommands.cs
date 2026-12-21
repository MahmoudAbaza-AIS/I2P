using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging;
using Platform.I2P.Application.HttpApiConnectors;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Contracts.Dtos;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Application.Commands.HttpApiConnectors;

public sealed record CreateHttpApiConnectorDraftCommand(CreateHttpApiConnectorDraftRequest Request)
    : IRequest<HttpApiConnectorIdDto>;

public sealed class CreateHttpApiConnectorDraftValidator : AbstractValidator<CreateHttpApiConnectorDraftCommand>
{
    public CreateHttpApiConnectorDraftValidator()
    {
        RuleFor(x => x.Request.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Request.SourceKind).NotEmpty();
        RuleFor(x => x.Request.OperationMethod).NotEmpty();
        RuleFor(x => x.Request.OperationPath).NotEmpty();
        RuleFor(x => x.Request.DestinationUrl).NotEmpty();
        RuleFor(x => x.Request.AuthScheme).NotEmpty();
        RuleFor(x => x.Request.NetworkPathKind).NotEmpty();
    }
}

public sealed class CreateHttpApiConnectorDraftHandler
    : IRequestHandler<CreateHttpApiConnectorDraftCommand, HttpApiConnectorIdDto>
{
    private readonly IHttpApiConnectorInstanceRepository _repository;
    private readonly IAuditWriter _audit;
    private readonly IUnitOfWork _uow;
    private readonly ICurrentUserContext _user;
    private readonly ILogger<CreateHttpApiConnectorDraftHandler> _logger;

    public CreateHttpApiConnectorDraftHandler(
        IHttpApiConnectorInstanceRepository repository,
        IAuditWriter audit,
        IUnitOfWork uow,
        ICurrentUserContext user,
        ILogger<CreateHttpApiConnectorDraftHandler> logger)
    {
        _repository = repository;
        _audit = audit;
        _uow = uow;
        _user = user;
        _logger = logger;
    }

    public async Task<HttpApiConnectorIdDto> Handle(
        CreateHttpApiConnectorDraftCommand command,
        CancellationToken cancellationToken)
    {
        var request = command.Request;
        var instance = HttpApiConnectorInstance.CreateDraft(
            _user.TenantId,
            request.Name,
            HttpApiConnectorMapping.ParseSourceKind(request.SourceKind),
            request.OperationMethod,
            request.OperationPath,
            request.DestinationUrl,
            HttpApiConnectorMapping.ToQueryConfigs(request.QueryParameters),
            HttpApiConnectorMapping.ParseAuthScheme(request.AuthScheme),
            HttpApiConnectorMapping.ParseNetworkPath(request.NetworkPathKind),
            string.IsNullOrWhiteSpace(_user.Subject) ? "unknown" : _user.Subject,
            request.ApiConnectorId,
            request.CredentialSecretReference,
            request.ApiKeyHeaderName,
            request.TokenEndpointUrl,
            request.ProvisionedRouteId);

        await HttpApiConnectorDuplicates.EnterAsync(cancellationToken);
        try
        {
            await HttpApiConnectorDuplicates.EnsureUniqueAsync(
                _repository,
                instance,
                excludedId: null,
                cancellationToken);

            await _repository.AddAsync(instance, cancellationToken);
            await TryAuditAsync(
                "HttpApiConnectorDraftCreated",
                instance.Id,
                $"Draft '{instance.Name}' created (source={instance.SourceKind}, host={SafeHost(instance.DestinationUrl)}).",
                cancellationToken);
            await _uow.SaveChangesAsync(cancellationToken);
            return new HttpApiConnectorIdDto(instance.Id);
        }
        finally
        {
            HttpApiConnectorDuplicates.Exit();
        }
    }

    private async Task TryAuditAsync(string action, Guid id, string details, CancellationToken ct)
    {
        try
        {
            await _audit.WriteAsync(new AuditEvent(
                action,
                string.IsNullOrWhiteSpace(_user.Subject) ? "unknown" : _user.Subject,
                details,
                Target: id.ToString("D")), ct);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Audit write failed for {Action} on {Id}", action, id);
        }
    }

    private static string SafeHost(string url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri) ? uri.IdnHost : "invalid-host";
}

public sealed record UpdateHttpApiConnectorDraftCommand(Guid Id, UpdateHttpApiConnectorDraftRequest Request)
    : IRequest<Unit>;

public sealed class UpdateHttpApiConnectorDraftValidator : AbstractValidator<UpdateHttpApiConnectorDraftCommand>
{
    public UpdateHttpApiConnectorDraftValidator()
    {
        RuleFor(x => x.Id).NotEmpty();
        RuleFor(x => x.Request.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Request.DestinationUrl).NotEmpty();
    }
}

public sealed class UpdateHttpApiConnectorDraftHandler : IRequestHandler<UpdateHttpApiConnectorDraftCommand, Unit>
{
    private readonly IHttpApiConnectorInstanceRepository _repository;
    private readonly IAuditWriter _audit;
    private readonly IUnitOfWork _uow;
    private readonly ICurrentUserContext _user;
    private readonly ILogger<UpdateHttpApiConnectorDraftHandler> _logger;

    public UpdateHttpApiConnectorDraftHandler(
        IHttpApiConnectorInstanceRepository repository,
        IAuditWriter audit,
        IUnitOfWork uow,
        ICurrentUserContext user,
        ILogger<UpdateHttpApiConnectorDraftHandler> logger)
    {
        _repository = repository;
        _audit = audit;
        _uow = uow;
        _user = user;
        _logger = logger;
    }

    public async Task<Unit> Handle(UpdateHttpApiConnectorDraftCommand command, CancellationToken cancellationToken)
    {
        var instance = await LoadAsync(command.Id, cancellationToken);
        var previousStatus = instance.Status;
        var request = command.Request;

        instance.UpdateDraftConfiguration(
            request.Name,
            request.OperationMethod,
            request.OperationPath,
            request.DestinationUrl,
            HttpApiConnectorMapping.ToQueryConfigs(request.QueryParameters),
            HttpApiConnectorMapping.ParseAuthScheme(request.AuthScheme),
            HttpApiConnectorMapping.ParseNetworkPath(request.NetworkPathKind),
            request.CredentialSecretReference,
            request.ApiKeyHeaderName,
            request.TokenEndpointUrl,
            request.ProvisionedRouteId);

        await HttpApiConnectorDuplicates.EnterAsync(cancellationToken);
        try
        {
            await HttpApiConnectorDuplicates.EnsureUniqueAsync(
                _repository,
                instance,
                excludedId: instance.Id,
                cancellationToken);

            await _repository.UpdateAsync(instance, cancellationToken);

            if (previousStatus != instance.Status && instance.Status == HttpApiConnectorStatus.Draft)
            {
                await TryAuditAsync(
                    "HttpApiConnectorApprovalInvalidated",
                    instance.Id,
                    "Approval invalidated because destination, credentials, or network path changed.",
                    cancellationToken);
            }

            await TryAuditAsync(
                "HttpApiConnectorUpdated",
                instance.Id,
                $"Instance '{instance.Name}' updated (status={instance.Status}).",
                cancellationToken);
            await _uow.SaveChangesAsync(cancellationToken);
            return Unit.Value;
        }
        finally
        {
            HttpApiConnectorDuplicates.Exit();
        }
    }

    private async Task<HttpApiConnectorInstance> LoadAsync(Guid id, CancellationToken ct) =>
        await _repository.GetByIdForTenantAsync(id, _user.TenantId, ct)
        ?? throw new KeyNotFoundException($"HTTP API connector instance '{id}' was not found.");

    private async Task TryAuditAsync(string action, Guid id, string details, CancellationToken ct)
    {
        try
        {
            await _audit.WriteAsync(new AuditEvent(
                action,
                string.IsNullOrWhiteSpace(_user.Subject) ? "unknown" : _user.Subject,
                details,
                Target: id.ToString("D")), ct);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Audit write failed for {Action} on {Id}", action, id);
        }
    }
}

public sealed record RequestHttpApiConnectorApprovalCommand(Guid Id) : IRequest<Unit>;
public sealed record ApproveHttpApiConnectorCommand(Guid Id) : IRequest<Unit>;
public sealed record RejectHttpApiConnectorCommand(Guid Id) : IRequest<Unit>;
public sealed record ActivateHttpApiConnectorCommand(Guid Id) : IRequest<Unit>;
public sealed record DeactivateHttpApiConnectorCommand(Guid Id) : IRequest<Unit>;

public sealed class RequestHttpApiConnectorApprovalHandler : IRequestHandler<RequestHttpApiConnectorApprovalCommand, Unit>
{
    private readonly IHttpApiConnectorInstanceRepository _repository;
    private readonly IAuditWriter _audit;
    private readonly IUnitOfWork _uow;
    private readonly ICurrentUserContext _user;
    private readonly ILogger<RequestHttpApiConnectorApprovalHandler> _logger;

    public RequestHttpApiConnectorApprovalHandler(
        IHttpApiConnectorInstanceRepository repository,
        IAuditWriter audit,
        IUnitOfWork uow,
        ICurrentUserContext user,
        ILogger<RequestHttpApiConnectorApprovalHandler> logger)
    {
        _repository = repository;
        _audit = audit;
        _uow = uow;
        _user = user;
        _logger = logger;
    }

    public async Task<Unit> Handle(RequestHttpApiConnectorApprovalCommand command, CancellationToken cancellationToken)
    {
        var instance = await _repository.GetByIdForTenantAsync(command.Id, _user.TenantId, cancellationToken)
            ?? throw new KeyNotFoundException($"HTTP API connector instance '{command.Id}' was not found.");
        instance.RequestApproval();
        await _repository.UpdateAsync(instance, cancellationToken);
        try
        {
            await _audit.WriteAsync(new AuditEvent(
                "HttpApiConnectorApprovalRequested",
                _user.Subject,
                $"Approval requested for '{instance.Name}'.",
                Target: instance.Id.ToString("D")), cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Audit failed for approval request {Id}", instance.Id);
        }

        await _uow.SaveChangesAsync(cancellationToken);
        return Unit.Value;
    }
}

public sealed class ApproveHttpApiConnectorHandler : IRequestHandler<ApproveHttpApiConnectorCommand, Unit>
{
    private readonly IHttpApiConnectorInstanceRepository _repository;
    private readonly IAuditWriter _audit;
    private readonly IUnitOfWork _uow;
    private readonly ICurrentUserContext _user;
    private readonly ILogger<ApproveHttpApiConnectorHandler> _logger;

    public ApproveHttpApiConnectorHandler(
        IHttpApiConnectorInstanceRepository repository,
        IAuditWriter audit,
        IUnitOfWork uow,
        ICurrentUserContext user,
        ILogger<ApproveHttpApiConnectorHandler> logger)
    {
        _repository = repository;
        _audit = audit;
        _uow = uow;
        _user = user;
        _logger = logger;
    }

    public async Task<Unit> Handle(ApproveHttpApiConnectorCommand command, CancellationToken cancellationToken)
    {
        var instance = await _repository.GetByIdForTenantAsync(command.Id, _user.TenantId, cancellationToken)
            ?? throw new KeyNotFoundException($"HTTP API connector instance '{command.Id}' was not found.");
        instance.Approve(string.IsNullOrWhiteSpace(_user.Subject) ? "unknown" : _user.Subject);
        await _repository.UpdateAsync(instance, cancellationToken);
        try
        {
            await _audit.WriteAsync(new AuditEvent(
                "HttpApiConnectorApproved",
                _user.Subject,
                $"Approved '{instance.Name}' for host {SafeHost(instance.DestinationUrl)}.",
                Target: instance.Id.ToString("D")), cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Audit failed for approve {Id}", instance.Id);
        }

        await _uow.SaveChangesAsync(cancellationToken);
        return Unit.Value;
    }

    private static string SafeHost(string url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri) ? uri.IdnHost : "invalid-host";
}

public sealed class RejectHttpApiConnectorHandler : IRequestHandler<RejectHttpApiConnectorCommand, Unit>
{
    private readonly IHttpApiConnectorInstanceRepository _repository;
    private readonly IAuditWriter _audit;
    private readonly IUnitOfWork _uow;
    private readonly ICurrentUserContext _user;
    private readonly ILogger<RejectHttpApiConnectorHandler> _logger;

    public RejectHttpApiConnectorHandler(
        IHttpApiConnectorInstanceRepository repository,
        IAuditWriter audit,
        IUnitOfWork uow,
        ICurrentUserContext user,
        ILogger<RejectHttpApiConnectorHandler> logger)
    {
        _repository = repository;
        _audit = audit;
        _uow = uow;
        _user = user;
        _logger = logger;
    }

    public async Task<Unit> Handle(RejectHttpApiConnectorCommand command, CancellationToken cancellationToken)
    {
        var instance = await _repository.GetByIdForTenantAsync(command.Id, _user.TenantId, cancellationToken)
            ?? throw new KeyNotFoundException($"HTTP API connector instance '{command.Id}' was not found.");
        instance.Reject();
        await _repository.UpdateAsync(instance, cancellationToken);
        try
        {
            await _audit.WriteAsync(new AuditEvent(
                "HttpApiConnectorRejected",
                _user.Subject,
                $"Rejected '{instance.Name}'.",
                Target: instance.Id.ToString("D")), cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Audit failed for reject {Id}", instance.Id);
        }

        await _uow.SaveChangesAsync(cancellationToken);
        return Unit.Value;
    }
}

public sealed class ActivateHttpApiConnectorHandler : IRequestHandler<ActivateHttpApiConnectorCommand, Unit>
{
    private readonly IHttpApiConnectorInstanceRepository _repository;
    private readonly IAuditWriter _audit;
    private readonly IUnitOfWork _uow;
    private readonly ICurrentUserContext _user;
    private readonly ILogger<ActivateHttpApiConnectorHandler> _logger;

    public ActivateHttpApiConnectorHandler(
        IHttpApiConnectorInstanceRepository repository,
        IAuditWriter audit,
        IUnitOfWork uow,
        ICurrentUserContext user,
        ILogger<ActivateHttpApiConnectorHandler> logger)
    {
        _repository = repository;
        _audit = audit;
        _uow = uow;
        _user = user;
        _logger = logger;
    }

    public async Task<Unit> Handle(ActivateHttpApiConnectorCommand command, CancellationToken cancellationToken)
    {
        var instance = await _repository.GetByIdForTenantAsync(command.Id, _user.TenantId, cancellationToken)
            ?? throw new KeyNotFoundException($"HTTP API connector instance '{command.Id}' was not found.");
        instance.Activate();
        await _repository.UpdateAsync(instance, cancellationToken);
        try
        {
            await _audit.WriteAsync(new AuditEvent(
                "HttpApiConnectorActivated",
                _user.Subject,
                $"Activated '{instance.Name}'. Scheduled execution may proceed only while Active.",
                Target: instance.Id.ToString("D")), cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Audit failed for activate {Id}", instance.Id);
        }

        await _uow.SaveChangesAsync(cancellationToken);
        return Unit.Value;
    }
}

public sealed class DeactivateHttpApiConnectorHandler : IRequestHandler<DeactivateHttpApiConnectorCommand, Unit>
{
    private readonly IHttpApiConnectorInstanceRepository _repository;
    private readonly IAuditWriter _audit;
    private readonly IUnitOfWork _uow;
    private readonly ICurrentUserContext _user;
    private readonly ILogger<DeactivateHttpApiConnectorHandler> _logger;

    public DeactivateHttpApiConnectorHandler(
        IHttpApiConnectorInstanceRepository repository,
        IAuditWriter audit,
        IUnitOfWork uow,
        ICurrentUserContext user,
        ILogger<DeactivateHttpApiConnectorHandler> logger)
    {
        _repository = repository;
        _audit = audit;
        _uow = uow;
        _user = user;
        _logger = logger;
    }

    public async Task<Unit> Handle(DeactivateHttpApiConnectorCommand command, CancellationToken cancellationToken)
    {
        var instance = await _repository.GetByIdForTenantAsync(command.Id, _user.TenantId, cancellationToken)
            ?? throw new KeyNotFoundException($"HTTP API connector instance '{command.Id}' was not found.");
        instance.Deactivate();
        await _repository.UpdateAsync(instance, cancellationToken);
        try
        {
            await _audit.WriteAsync(new AuditEvent(
                "HttpApiConnectorDeactivated",
                _user.Subject,
                $"Deactivated '{instance.Name}'.",
                Target: instance.Id.ToString("D")), cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Audit failed for deactivate {Id}", instance.Id);
        }

        await _uow.SaveChangesAsync(cancellationToken);
        return Unit.Value;
    }
}
