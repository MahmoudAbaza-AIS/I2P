using System.Text.Json;
using FluentAssertions;

namespace Platform.I2P.Api.Tests;

/// <summary>
/// One-shot helper: set OPENAPI_EXPORT_PATH to refresh Platform.UI/openapi/platform-i2p.v1.json.
/// </summary>
public sealed class OpenApiExportHelper
{
    [Fact]
    public async Task Export_OpenApi_When_Path_Configured()
    {
        var path = Environment.GetEnvironmentVariable("OPENAPI_EXPORT_PATH");
        if (string.IsNullOrWhiteSpace(path))
        {
            return;
        }

        await using var factory = new DevBearerApiFactory();
        var client = factory.CreateClient();
        var json = await client.GetStringAsync("/openapi/v1.json");
        var formatted = JsonSerializer.Serialize(
            JsonDocument.Parse(json),
            new JsonSerializerOptions { WriteIndented = true });
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await File.WriteAllTextAsync(path, formatted);
        File.Exists(path).Should().BeTrue();
    }
}
