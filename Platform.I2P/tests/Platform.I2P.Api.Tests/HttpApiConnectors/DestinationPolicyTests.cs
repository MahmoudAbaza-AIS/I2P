using FluentAssertions;
using Microsoft.Extensions.Options;
using Platform.I2P.Application.Options;
using Platform.I2P.Application.Ports;
using Platform.I2P.Domain.Entities;
using Platform.I2P.Infrastructure.HttpApi;

namespace Platform.I2P.Api.Tests.HttpApiConnectors;

public sealed class DestinationPolicyTests
{
    [Fact]
    public async Task Blocks_Metadata_And_Imds_Hosts()
    {
        var policy = CreatePolicy();
        var instance = ApprovedInstance("https://169.254.169.254/latest/meta-data/");

        var act = async () => await policy.EnsureOutboundAllowedAsync(instance);
        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*blocked*");
    }

    [Fact]
    public async Task ProvisionedCustomerRoute_Does_Not_Fallback_To_Direct_When_Unresolved()
    {
        var policy = CreatePolicy(routes: new Dictionary<string, string>());
        var instance = ApprovedInstance(
            "https://customer.example.com/private",
            network: HttpApiNetworkPathKind.ProvisionedCustomerRoute,
            routeId: "unknown");

        var act = async () => await policy.ResolveRequestUriAsync(instance);
        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*Failing closed*");
    }

    [Fact]
    public async Task ProvisionedCustomerRoute_Resolves_Configured_Gateway()
    {
        var policy = CreatePolicy(new Dictionary<string, string>
        {
            ["site-a"] = "https://gateway.example.com/"
        });
        var instance = ApprovedInstance(
            "https://customer.example.com/api/items",
            network: HttpApiNetworkPathKind.ProvisionedCustomerRoute,
            routeId: "site-a");

        var uri = await policy.ResolveRequestUriAsync(instance);
        uri.Host.Should().Be("gateway.example.com");
        uri.AbsolutePath.Should().Be("/api/items");
    }

    [Fact]
    public async Task PublicHttps_Rejects_Private_Literal_Ip()
    {
        var policy = CreatePolicy();
        var instance = ApprovedInstance("https://10.0.0.8/api");

        var act = async () => await policy.EnsureOutboundAllowedAsync(instance);
        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*blocked address*");
    }

    [Fact]
    public async Task Draft_Cannot_Pass_Outbound_Gate()
    {
        var policy = CreatePolicy();
        var draft = HttpApiConnectorInstance.CreateDraft(
            "t1",
            "Draft",
            HttpApiSourceKind.Manual,
            "GET",
            "/",
            "https://customer.example.com/x",
            [],
            HttpApiAuthScheme.None,
            HttpApiNetworkPathKind.PublicHttps,
            "user");

        var act = async () => await policy.EnsureOutboundAllowedAsync(draft);
        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*Approved or Active*");
    }

    private static DestinationPolicy CreatePolicy(Dictionary<string, string>? routes = null)
    {
        var options = Options.Create(new HttpApiConnectorOptions
        {
            ProvisionedRoutes = routes ?? new Dictionary<string, string>
            {
                ["site-a"] = "https://gateway.example.com/"
            }
        });
        IProvisionedRouteResolver resolver = new ConfigProvisionedRouteResolver(options);
        return new DestinationPolicy(options, resolver);
    }

    private static HttpApiConnectorInstance ApprovedInstance(
        string url,
        HttpApiNetworkPathKind network = HttpApiNetworkPathKind.PublicHttps,
        string? routeId = null)
    {
        var instance = HttpApiConnectorInstance.CreateDraft(
            "t1",
            "Approved",
            HttpApiSourceKind.Manual,
            "GET",
            "/",
            url,
            [],
            HttpApiAuthScheme.None,
            network,
            "user",
            provisionedRouteId: routeId);
        instance.RequestApproval();
        instance.Approve("approver");
        return instance;
    }
}
