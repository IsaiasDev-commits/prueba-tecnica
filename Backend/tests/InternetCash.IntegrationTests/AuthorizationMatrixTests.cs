using System.Net;
using System.Text;
using InternetCash.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Xunit.Abstractions;

namespace InternetCash.IntegrationTests;

/// <summary>
/// Recorre TODOS los endpoints registrados y comprueba contra la API real que sin token responden 401 y que los roles
/// no autorizados reciben 403. Los anónimos se fijan en una lista explícita: un [AllowAnonymous] nuevo hace fallar
/// la prueba hasta que se revise.
/// </summary>
[Collection(SqlServerCollection.Name)]
public class AuthorizationMatrixTests(SqlServerFixture sql, ITestOutputHelper output)
{
    private static readonly HashSet<string> ExpectedAnonymous =
    [
        "POST api/auth/login", "POST api/auth/refresh", "POST api/auth/forgot-password", "POST api/auth/reset-password",
    ];

    private sealed record Endpoint(string Method, string Route, bool Anonymous, string[] Roles, bool Multipart)
    {
        public string Key => $"{Method} {Route}";
        /// <summary>Ruta con los parámetros sustituidos por valores válidos de formato (la autorización va antes que la lógica).</summary>
        public string Url => "/" + System.Text.RegularExpressions.Regex.Replace(Route, "{([^}:]+)(:[^}]+)?}", m =>
            m.Groups[2].Value.Contains("int") ? "1" : m.Groups[2].Value.Contains("guid") ? Guid.Empty.ToString()
            : m.Groups[1].Value.Contains("identification") ? "0102030405" : "1");
    }

    private static List<Endpoint> Endpoints(IServiceProvider services) =>
        services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .Where(e => e.RoutePattern.RawText?.StartsWith("api/") == true)
            .SelectMany(e =>
            {
                var methods = e.Metadata.GetMetadata<Microsoft.AspNetCore.Routing.HttpMethodMetadata>()?.HttpMethods ?? ["GET"];
                var anonymous = e.Metadata.GetMetadata<IAllowAnonymous>() is not null;
                // Los endpoints que declaran [Consumes] rechazan otro tipo de contenido (415) antes de autorizar.
                var multipart = e.Metadata.GetMetadata<Microsoft.AspNetCore.Http.Metadata.IAcceptsMetadata>()?.ContentTypes
                    .Any(t => t.StartsWith("multipart/", StringComparison.OrdinalIgnoreCase)) == true;
                var roles = e.Metadata.GetOrderedMetadata<IAuthorizeData>()
                    .Where(a => !string.IsNullOrEmpty(a.Roles))
                    .Select(a => a.Roles!.Split(',').Select(r => r.Trim()).ToHashSet())
                    .Aggregate((HashSet<string>?)null, (acc, set) => acc is null ? set : acc.Intersect(set).ToHashSet());
                return methods.Select(m => new Endpoint(m, e.RoutePattern.RawText!, anonymous, roles?.ToArray() ?? [Roles.Admin, Roles.Manager, Roles.Cashier], multipart));
            })
            .OrderBy(e => e.Route).ThenBy(e => e.Method)
            .ToList();

    private static HttpRequestMessage Request(Endpoint e) => new(new HttpMethod(e.Method), e.Url)
    {
        Content = e.Method is "GET" or "DELETE" ? null
            : e.Multipart ? new MultipartFormDataContent { { new ByteArrayContent([]), "file", "vacio.csv" } }
            : new StringContent("{}", Encoding.UTF8, "application/json"),
    };

    [Fact]
    public async Task Every_endpoint_rejects_missing_tokens_and_unauthorized_roles()
    {
        await using var factory = new ApiFactory(sql);
        using var admin = await factory.AdminClientAsync();
        var tokens = new Dictionary<string, string>
        {
            [Roles.Admin] = admin.DefaultRequestHeaders.Authorization!.Parameter!,
            [Roles.Manager] = await factory.CreateUserAndLoginAsync(admin, Roles.ManagerId, "gestor2025"),
            [Roles.Cashier] = await factory.CreateUserAndLoginAsync(admin, Roles.CashierId, "cajero2025"),
        };
        using var anonymous = factory.CreateClient();
        var endpoints = Endpoints(factory.Services);
        var failures = new List<string>();
        var checks = 0;

        foreach (var e in endpoints)
        {
            if (!e.Anonymous)
            {
                var status = (await anonymous.SendAsync(Request(e))).StatusCode;
                checks++;
                if (status != HttpStatusCode.Unauthorized) failures.Add($"{e.Key} sin token → {(int)status} (esperado 401)");
            }
            foreach (var role in tokens.Keys.Where(r => !e.Anonymous && !e.Roles.Contains(r)))
            {
                using var client = factory.ClientWithToken(tokens[role]);
                var status = (await client.SendAsync(Request(e))).StatusCode;
                checks++;
                if (status != HttpStatusCode.Forbidden) failures.Add($"{e.Key} como {role} → {(int)status} (esperado 403)");
            }
            output.WriteLine($"{e.Key,-55} {(e.Anonymous ? "anónimo" : string.Join(", ", e.Roles))}");
        }

        output.WriteLine($"{endpoints.Count} endpoints, {checks} comprobaciones");
        Assert.True(failures.Count == 0, string.Join(Environment.NewLine, failures));
        Assert.Equal(ExpectedAnonymous.Order(), endpoints.Where(e => e.Anonymous).Select(e => e.Key).Order());
        Assert.True(endpoints.Count >= 85, $"Solo se encontraron {endpoints.Count} endpoints: ¿cambió el descubrimiento?");
    }
}
