using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace InternetCash.IntegrationTests;

[Collection(SqlServerCollection.Name)]
public class HealthTests(SqlServerFixture sql)
{
    [Theory]
    [InlineData("/health/ready", true)]
    [InlineData("/health", true)]
    [InlineData("/health/live", false)]
    public async Task Health_endpoints_report_the_database_check_only_when_ready(string path, bool includesDatabase)
    {
        await using var factory = new ApiFactory(sql);
        using var client = factory.CreateClient();

        var response = await client.GetAsync(path);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Healthy", body.GetProperty("status").GetString());
        var names = body.GetProperty("checks").EnumerateArray().Select(c => c.GetProperty("name").GetString()).ToList();
        Assert.Equal(includesDatabase, names.Contains("sqlserver"));
    }
}
