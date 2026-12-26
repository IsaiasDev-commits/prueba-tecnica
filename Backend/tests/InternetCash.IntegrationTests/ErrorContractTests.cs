using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace InternetCash.IntegrationTests;

/// <summary>Formato de error (Problem Details), correlación y ausencia de detalles internos (hallazgos O1, S4, S8).</summary>
[Collection(SqlServerCollection.Name)]
public class ErrorContractTests(SqlServerFixture sql)
{
    private static async Task<JsonElement> ProblemAsync(HttpResponseMessage response)
    {
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    [Fact]
    public async Task Business_errors_are_problem_details_with_stable_code_and_correlation_id()
    {
        await using var factory = new ApiFactory(sql);
        using var client = await factory.AdminClientAsync();
        client.DefaultRequestHeaders.Add("X-Request-Id", "req-123.abc");

        var response = await client.GetAsync("/api/users/999999");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("req-123.abc", response.Headers.GetValues("X-Correlation-Id").Single());
        var problem = await ProblemAsync(response);
        Assert.Equal(404, problem.GetProperty("status").GetInt32());
        Assert.Equal("not_found", problem.GetProperty("code").GetString());
        Assert.Equal("Usuario no encontrado.", problem.GetProperty("detail").GetString());
        Assert.Equal("No encontrado", problem.GetProperty("title").GetString());
        Assert.Equal("req-123.abc", problem.GetProperty("correlationId").GetString());
    }

    [Fact]
    public async Task Validation_errors_carry_field_messages()
    {
        await using var factory = new ApiFactory(sql);
        using var client = await factory.AdminClientAsync();

        var response = await client.PostAsJsonAsync("/api/users", new { username = "x", fullName = "", email = "no", password = "1", rolId = 3 });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await ProblemAsync(response);
        Assert.Equal("validation_failed", problem.GetProperty("code").GetString());
        Assert.True(problem.GetProperty("errors").TryGetProperty("username", out _));
        Assert.True(problem.TryGetProperty("correlationId", out _));
    }

    [Fact]
    public async Task Malformed_json_is_a_validation_problem_too()
    {
        await using var factory = new ApiFactory(sql);
        using var client = await factory.AdminClientAsync();
        using var malformed = new StringContent("{ no es json", System.Text.Encoding.UTF8, "application/json");
        var response = await client.PostAsync("/api/users", malformed);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await ProblemAsync(response);
        Assert.Equal("validation_failed", problem.GetProperty("code").GetString());
        Assert.True(problem.TryGetProperty("correlationId", out _));
    }

    [Fact]
    public async Task Unsafe_correlation_ids_are_replaced()
    {
        await using var factory = new ApiFactory(sql);
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.TryAddWithoutValidation("X-Correlation-Id", "abc\" ; drop<script>");
        var response = await client.GetAsync("/health");
        var id = response.Headers.GetValues("X-Correlation-Id").Single();
        Assert.NotEqual("abc\" ; drop<script>", id);
        Assert.Matches("^[A-Za-z0-9._:-]+$", id);
    }

    [Fact]
    public async Task Missing_token_is_401_problem_details()
    {
        await using var factory = new ApiFactory(sql);
        using var client = factory.CreateClient();
        var response = await client.GetAsync("/api/users");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        var problem = await ProblemAsync(response);
        Assert.Equal("unauthorized", problem.GetProperty("code").GetString());
    }

    [Theory]
    [InlineData("Production")]
    [InlineData("Development")]
    public async Task Unexpected_errors_never_expose_exception_details(string environment)
    {
        await using var factory = new ApiFactory(sql, environment);
        using var client = factory.CreateClient();

        var response = await client.GetAsync(ApiFactory.ThrowingPath);

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("NoDebeVerse", body);
        Assert.DoesNotContain("InvalidOperationException", body);
        Assert.DoesNotContain("   at ", body);
        var problem = JsonDocument.Parse(body).RootElement;
        Assert.Equal("internal_error", problem.GetProperty("code").GetString());
        Assert.Equal("Ocurrió un error inesperado. Intente nuevamente.", problem.GetProperty("detail").GetString());
    }

    [Theory]
    [InlineData("Production", HttpStatusCode.NotFound)]
    [InlineData("Development", HttpStatusCode.OK)]
    public async Task Swagger_is_only_published_in_development(string environment, HttpStatusCode expected)
    {
        await using var factory = new ApiFactory(sql, environment);
        using var client = factory.CreateClient();
        Assert.Equal(expected, (await client.GetAsync("/swagger/v1/swagger.json")).StatusCode);
    }
}
