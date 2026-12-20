using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using NSubstitute;
using NSubstitute.ExceptionExtensions;
using Platform.I2P.Application.Commands.ImportApiConnector;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Domain.ValueObjects;
using ApiConnectorOptions = Platform.I2P.Application.Options.ApiConnectorOptions;

namespace Platform.I2P.Application.Tests;

/// <summary>
/// Mongo insert and SQL audit are not atomic. If audit fails after a successful
/// catalog write, the command still returns the created id (does not claim nothing was saved).
/// </summary>
public sealed class ImportApiConnectorAuditFailureTests
{
    [Fact]
    public async Task Import_Returns_Created_Id_When_Audit_Write_Fails_After_Persist()
    {
        var parser = Substitute.For<IOpenApiDefinitionParser>();
        var repository = Substitute.For<IApiConnectorRepository>();
        var audit = Substitute.For<IAuditWriter>();
        var uow = Substitute.For<IUnitOfWork>();
        var user = Substitute.For<ICurrentUserContext>();

        user.Subject.Returns("auditor");
        parser.Parse(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<ApiConnectorParseLimits>())
            .Returns(new ParsedOpenApiDefinition(
                new OpenApiDefinition("a.json", "json", "3.0.3", """{"openapi":"3.0.3"}"""),
                [new ApiOperation("GET", "/x", null, null)]));

        ApiConnector? saved = null;
        repository.InsertAsync(Arg.Any<ApiConnector>(), Arg.Any<CancellationToken>())
            .Returns(ci =>
            {
                saved = ci.Arg<ApiConnector>();
                return Task.CompletedTask;
            });

        audit.WriteAsync(Arg.Any<AuditEvent>(), Arg.Any<CancellationToken>())
            .ThrowsAsync(new InvalidOperationException("SQL audit unavailable"));

        var handler = new ImportApiConnectorHandler(
            parser,
            repository,
            audit,
            uow,
            user,
            Microsoft.Extensions.Options.Options.Create(new ApiConnectorOptions()),
            NullLogger<ImportApiConnectorHandler>.Instance);

        var result = await handler.Handle(
            new ImportApiConnectorCommand("Label", "a.json", """{"openapi":"3.0.3"}"""),
            CancellationToken.None);

        saved.Should().NotBeNull();
        result.Id.Should().Be(saved!.Id);
        await uow.DidNotReceive().SaveChangesAsync(Arg.Any<CancellationToken>());
    }
}
