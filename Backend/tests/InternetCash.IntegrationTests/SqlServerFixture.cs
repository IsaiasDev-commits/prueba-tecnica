using Testcontainers.MsSql;

namespace InternetCash.IntegrationTests;

/// <summary>
/// Un SQL Server real (Testcontainers) compartido por todas las pruebas de integración (decisión D-7).
/// Cada <see cref="ApiFactory"/> crea su propia base de datos en este servidor.
/// </summary>
public sealed class SqlServerFixture : IAsyncLifetime
{
    /// <summary>La misma imagen, con versión fija, que docker-compose.yml (SQL Server 2022 CU28 GDR1).</summary>
    public const string Image = "mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04";

    private readonly MsSqlContainer _container = new MsSqlBuilder(Image).Build();

    public string ConnectionString(string database) =>
        new Microsoft.Data.SqlClient.SqlConnectionStringBuilder(_container.GetConnectionString())
        {
            InitialCatalog = database,
            TrustServerCertificate = true,
        }.ConnectionString;

    public Task InitializeAsync() => _container.StartAsync();

    public Task DisposeAsync() => _container.DisposeAsync().AsTask();
}

[CollectionDefinition(Name)]
public sealed class SqlServerCollection : ICollectionFixture<SqlServerFixture>
{
    public const string Name = "sql-server";
}
