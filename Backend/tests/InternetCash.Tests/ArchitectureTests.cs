using System.Reflection;
using InternetCash.Api.Controllers;
using InternetCash.Application.Abstractions;
using InternetCash.Domain.Entities;
using InternetCash.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc;
using NetArchTest.Rules;

namespace InternetCash.Tests;

/// <summary>
/// Reglas de dependencia de la arquitectura Onion (Domain ← Application ← Infrastructure ← Api).
/// Fallan con la lista de tipos infractores si alguien introduce una dependencia prohibida.
/// </summary>
public class ArchitectureTests
{
    private static readonly Assembly Domain = typeof(User).Assembly;
    private static readonly Assembly Application = typeof(IAppDbContext).Assembly;
    private static readonly Assembly Infrastructure = typeof(AppDbContext).Assembly;
    private static readonly Assembly Api = typeof(AuthController).Assembly;

    private const string DomainNs = "InternetCash.Domain";
    private const string ApplicationNs = "InternetCash.Application";
    private const string InfrastructureNs = "InternetCash.Infrastructure";
    private const string ApiNs = "InternetCash.Api";

    private static void AssertSuccess(TestResult result, string rule)
    {
        var offenders = result.FailingTypeNames ?? [];
        Assert.True(result.IsSuccessful, $"{rule}. Tipos que la incumplen: {string.Join(", ", offenders)}");
    }

    [Fact]
    public void Domain_does_not_depend_on_other_layers_or_frameworks() =>
        AssertSuccess(Types.InAssembly(Domain).ShouldNot()
            .HaveDependencyOnAny(ApplicationNs, InfrastructureNs, ApiNs, "Microsoft.EntityFrameworkCore", "Microsoft.AspNetCore")
            .GetResult(), "Domain solo puede depender de sí mismo y de la BCL");

    [Fact]
    public void Application_does_not_depend_on_outer_layers() =>
        AssertSuccess(Types.InAssembly(Application).ShouldNot()
            .HaveDependencyOnAny(InfrastructureNs, ApiNs, "Microsoft.AspNetCore")
            .GetResult(), "Application no conoce Infrastructure ni Api");

    /// <summary>
    /// Decisión D-1: Application acepta <c>DbSet</c>/LINQ de EF Core, pero no el proveedor de base de datos ni las
    /// transacciones o la fachada de EF (se usan los puertos IAppTransaction y UniqueConstraintViolationException),
    /// ni las librerías concretas de hash, tokens u hojas de cálculo (puertos IPasswordHasher, ITokenService, ISpreadsheetReader).
    /// </summary>
    [Fact]
    public void Application_does_not_depend_on_database_provider_or_concrete_libraries() =>
        AssertSuccess(Types.InAssembly(Application).ShouldNot()
            .HaveDependencyOnAny(
                "Microsoft.Data.SqlClient", "Microsoft.EntityFrameworkCore.SqlServer",
                "Microsoft.EntityFrameworkCore.Storage", "Microsoft.EntityFrameworkCore.Infrastructure",
                "BCrypt", "ClosedXML", "DocumentFormat.OpenXml", "System.IdentityModel.Tokens.Jwt", "MailKit", "System.Net.Mail")
            .GetResult(), "Application depende de puertos, no de implementaciones");

    [Fact]
    public void Infrastructure_does_not_depend_on_Api() =>
        AssertSuccess(Types.InAssembly(Infrastructure).ShouldNot().HaveDependencyOn(ApiNs).GetResult(),
            "Infrastructure no conoce la capa de presentación");

    [Fact]
    public void Controllers_use_application_services_not_persistence() =>
        AssertSuccess(Types.InAssembly(Api).That().Inherit(typeof(ControllerBase)).ShouldNot()
            .HaveDependencyOnAny("Microsoft.EntityFrameworkCore", $"{InfrastructureNs}.Persistence", typeof(IAppDbContext).FullName!)
            .GetResult(), "Los controladores delegan en servicios de Application");

    [Fact]
    public void Controllers_follow_naming_and_location_conventions() =>
        AssertSuccess(Types.InAssembly(Api).That().Inherit(typeof(ControllerBase)).Should()
            .HaveNameEndingWith("Controller").And().ResideInNamespace($"{ApiNs}.Controllers")
            .GetResult(), "Controladores en Api.Controllers con sufijo Controller");

    [Fact]
    public void Project_references_point_inwards_only()
    {
        static string[] Refs(Assembly a) => a.GetReferencedAssemblies().Select(r => r.Name!).Where(n => n.StartsWith("InternetCash.")).ToArray();
        Assert.Empty(Refs(Domain));
        Assert.Equal(["InternetCash.Domain"], Refs(Application));
        Assert.DoesNotContain("InternetCash.Api", Refs(Infrastructure));
    }
}
