using System.Net;
using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;
using Platform.I2P.Application.Security;
using Platform.I2P.Connectors.HttpApi;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Api.Tests.HttpApiConnectors;

public sealed class HttpApiConnectorRedirectTests
{
    [Fact]
    public async Task Redirect_Response_Fails_Without_Following()
    {
        var handler = new StubHandler(new HttpResponseMessage(HttpStatusCode.Found)
        {
            Headers = { Location = new Uri("https://evil.example.com/steal") }
        });
        var httpClientFactory = new FixedHttpClientFactory(
            HttpApiConnector.HttpClientName,
            new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(5) });

        var connector = new HttpApiConnector(
            httpClientFactory,
            new AllowAllDestinationPolicy(),
            new NoSecrets(),
            new NoTokens(),
            Options.Create(new HttpApiConnectorOptions()),
            NullLogger<HttpApiConnector>.Instance);

        var instance = HttpApiConnectorInstance.CreateDraft(
            "t1",
            "Redirect",
            HttpApiSourceKind.Manual,
            "GET",
            "/",
            "https://customer.example.com/api",
            [],
            HttpApiAuthScheme.None,
            HttpApiNetworkPathKind.PublicHttps,
            "user");
        instance.RequestApproval();
        instance.Approve("approver");

        var result = await connector.TestGetAsync(instance);
        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(302);
        result.Message.Should().Contain("Redirects are disabled");
        handler.SendCount.Should().Be(1);
    }

    private sealed class StubHandler : HttpMessageHandler
    {
        private readonly HttpResponseMessage _response;
        public int SendCount { get; private set; }

        public StubHandler(HttpResponseMessage response) => _response = response;

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            SendCount++;
            return Task.FromResult(_response);
        }
    }

    private sealed class FixedHttpClientFactory : IHttpClientFactory
    {
        private readonly string _name;
        private readonly HttpClient _client;

        public FixedHttpClientFactory(string name, HttpClient client)
        {
            _name = name;
            _client = client;
        }

        public HttpClient CreateClient(string name) =>
            name == _name ? _client : throw new InvalidOperationException($"Unexpected client '{name}'.");
    }

    private sealed class AllowAllDestinationPolicy : IDestinationPolicy
    {
        public Task EnsureOutboundAllowedAsync(
            HttpApiConnectorInstance instance,
            CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public Task<Uri> ResolveRequestUriAsync(
            HttpApiConnectorInstance instance,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(new Uri(instance.DestinationUrl));
    }

    private sealed class NoSecrets : ISecretsProvider
    {
        public Task<string?> GetSecretAsync(string secretReference, CancellationToken cancellationToken = default) =>
            Task.FromResult<string?>(null);
    }

    private sealed class NoTokens : IAccessTokenProvider
    {
        public Task<string> GetAccessTokenAsync(string secretReference, CancellationToken cancellationToken = default) =>
            Task.FromResult("unused");
    }
}
