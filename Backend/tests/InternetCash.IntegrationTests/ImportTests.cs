using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Imports;
using InternetCash.Domain;
using InternetCash.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using static InternetCash.IntegrationTests.ImportTestSupport;

namespace InternetCash.IntegrationTests;

/// <summary>Cargas masivas en segundo plano (D-4) sobre SQL Server real.</summary>
[Collection(SqlServerCollection.Name)]
public class ImportTests(SqlServerFixture sql)
{
    private static readonly Dictionary<string, string?> SmallBatches = new()
    {
        ["Imports:BatchSize"] = "100",
        ["RateLimits:BulkUpload:PermitLimit"] = "1000",
    };

    private ApiFactory Factory(Dictionary<string, string?>? extra = null) =>
        new(sql, settings: new Dictionary<string, string?>(SmallBatches.Concat(extra ?? [])));

    private static async Task<HttpClient> CashierAsync(ApiFactory factory, string username = "cajeroimp1")
    {
        using var admin = await factory.AdminClientAsync();
        return factory.ClientWithToken(await factory.CreateUserAndLoginAsync(admin, Roles.CashierId, username));
    }

    [Fact]
    public async Task A_client_file_is_processed_in_background_batches_with_row_level_errors_and_audit()
    {
        await using var factory = Factory();
        using var cashier = await CashierAsync(factory);
        const int rows = 1_250;
        var (expectedCreated, expectedFailed) = ExpectedClients(rows);

        var response = await cashier.PostAsync("/api/clients/bulk", File(ClientsCsv(rows, 101), "clientes.csv"));
        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        var id = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
        Assert.Equal($"/api/imports/{id}", response.Headers.Location?.OriginalString);

        var job = await WaitAsync(cashier, id);
        Assert.Equal("Completed", job.GetProperty("status").GetString());
        Assert.Equal(rows, job.GetProperty("totalRows").GetInt32());
        Assert.Equal(rows, job.GetProperty("processedRows").GetInt32());
        Assert.Equal(expectedCreated, job.GetProperty("createdRows").GetInt32());
        Assert.Equal(expectedFailed, job.GetProperty("failedRows").GetInt32());

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(expectedCreated, await db.Clients.CountAsync(c => c.Identification.StartsWith("1101")));

        // Errores con el número de fila real: índice 25 → fila 27 (correo); índice 99 → fila 101 (repetida).
        var errors = await cashier.GetFromJsonAsync<JsonElement>($"/api/imports/{id}/errors?pageSize=100");
        Assert.Equal(expectedFailed, errors.GetProperty("totalCount").GetInt32());
        var items = errors.GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(27, items[0].GetProperty("row").GetInt32());
        Assert.Contains("correo", items[0].GetProperty("message").GetString(), StringComparison.OrdinalIgnoreCase);
        Assert.Contains(items, e => e.GetProperty("row").GetInt32() == 101 && e.GetProperty("message").GetString()!.Contains("repetida"));

        var csv = await cashier.GetAsync($"/api/imports/{id}/errors.csv");
        Assert.Equal("text/csv", csv.Content.Headers.ContentType?.MediaType);
        var bytes = await csv.Content.ReadAsByteArrayAsync();
        Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF }, bytes[..3]);
        Assert.NotEqual(new byte[] { 0xEF, 0xBB, 0xBF }, bytes[3..6]); // un solo BOM
        var lines = Encoding.UTF8.GetString(bytes[3..]).Split('\n', StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal("fila;error", lines[0].TrimEnd('\r'));
        Assert.Equal(expectedFailed + 1, lines.Length);

        // Auditoría: una alta por cliente, a nombre del cajero y con la correlación del trabajo.
        var cashierId = await db.Users.Where(u => u.Username == "cajeroimp1").Select(u => u.UserId).SingleAsync();
        Assert.Equal(expectedCreated, await db.AuditLogs.CountAsync(a => a.EntityType == "Client" && a.Action == AuditActions.Create
            && a.UserId == cashierId && a.CorrelationId == $"import-{id}"));
        Assert.True(await db.AuditLogs.AnyAsync(a => a.Action == AuditActions.ImportCompleted && a.EntityId == id));
        // El archivo temporal se eliminó.
        Assert.Empty(Directory.EnumerateFiles(factory.ImportStorage));
    }

    [Fact]
    public async Task Uploading_the_same_file_again_returns_the_existing_job()
    {
        await using var factory = Factory();
        using var cashier = await CashierAsync(factory);
        var content = ClientsCsv(120, 102);

        var first = await UploadAsync(cashier, "clients", File(content, "a.csv"));
        await WaitAsync(cashier, first);
        var second = await UploadAsync(cashier, "clients", File(content, "otro-nombre.csv"), HttpStatusCode.OK);

        Assert.Equal(first, second);
        using var scope = factory.Services.CreateScope();
        Assert.Equal(1, await scope.ServiceProvider.GetRequiredService<AppDbContext>().ImportJobs.CountAsync());
    }

    [Fact]
    public async Task A_file_over_the_row_limit_fails_whole_without_creating_any_row()
    {
        await using var factory = Factory(new() { ["Imports:MaxRows"] = "100" });
        using var cashier = await CashierAsync(factory);

        var job = await WaitAsync(cashier, await UploadAsync(cashier, "clients", File(ClientsCsv(150, 103), "c.csv")));

        Assert.Equal("Failed", job.GetProperty("status").GetString());
        Assert.Contains("150 filas", job.GetProperty("failureReason").GetString());
        Assert.Equal(0, job.GetProperty("createdRows").GetInt32());
        using var scope = factory.Services.CreateScope();
        Assert.False(await scope.ServiceProvider.GetRequiredService<AppDbContext>().Clients.AnyAsync(c => c.Identification.StartsWith("1103")));
    }

    [Theory]
    [InlineData("c.csv", "nombres,apellidos\nAna,Pérez\n", "Faltan columnas obligatorias")]
    [InlineData("c.xlsx", "nombres,apellidos\n", "no es un libro de Excel")]
    [InlineData("c.txt", "nombres\n", "Formato no soportado")]
    public async Task Invalid_files_are_rejected_at_upload_and_not_stored(string name, string content, string message)
    {
        await using var factory = Factory();
        using var cashier = await CashierAsync(factory);

        var response = await cashier.PostAsync("/api/clients/bulk", File(content, name));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains(message, (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());
        Assert.Empty(Directory.EnumerateFiles(factory.ImportStorage));
    }

    [Fact]
    public async Task A_file_over_50_MB_is_rejected_with_413_and_a_clear_message()
    {
        await using var factory = Factory();
        using var cashier = await CashierAsync(factory);

        var response = await cashier.PostAsync("/api/clients/bulk", File(new byte[51 * 1024 * 1024], "c.csv"));

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("payload_too_large", problem.GetProperty("code").GetString());
        Assert.Contains("50 MB", problem.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task A_transient_failure_resumes_from_the_last_committed_batch_without_duplicating_rows()
    {
        var failures = new FailOnce(atBatch: 3);
        await using var factory = new ApiFactory(sql, settings: SmallBatches)
        {
            // El manejador real de clientes se sustituye por uno que falla una vez, tras el tercer lote.
            TestServices = s =>
            {
                s.Remove(s.Single(d => d.ImplementationType == typeof(ClientImportHandler)));
                s.AddScoped<IImportHandler>(sp => new FlakyHandler(new ClientImportHandler(sp.GetRequiredService<IAppDbContext>()), failures));
            },
        };
        using var cashier = await CashierAsync(factory);
        const int rows = 550;
        var (expectedCreated, expectedFailed) = ExpectedClients(rows);

        var job = await WaitAsync(cashier, await UploadAsync(cashier, "clients", File(ClientsCsv(rows, 104), "c.csv")));

        Assert.True(failures.Failed);
        Assert.Equal("Completed", job.GetProperty("status").GetString());
        Assert.Equal(expectedCreated, job.GetProperty("createdRows").GetInt32());
        Assert.Equal(expectedFailed, job.GetProperty("failedRows").GetInt32());
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(expectedCreated, await db.Clients.CountAsync(c => c.Identification.StartsWith("1104")));
        Assert.Equal(expectedFailed, await db.ImportJobErrors.CountAsync());
        Assert.Equal(2, await db.ImportJobs.Select(j => j.Attempts).SingleAsync());
    }

    [Fact]
    public async Task A_job_abandoned_by_a_crashed_instance_is_resumed_after_restart()
    {
        var database = $"it_{Guid.NewGuid():N}";
        var storage = Path.Combine(Path.GetTempPath(), $"it-imports-{Guid.NewGuid():N}");
        string id;
        // Instancia 1: sin procesador (se "cae" antes de procesar). Se simula que tomó el trabajo y procesó 200 filas.
        await using (var crashed = new ApiFactory(sql, settings: SmallBatches)
        {
            Database = database,
            ImportStorage = storage,
            TestServices = s => s.RemoveAll<IHostedService>(),
        })
        {
            using var cashier = await CashierAsync(crashed);
            id = await UploadAsync(cashier, "clients", File(ClientsCsv(300, 105), "c.csv"));
            using var scope = crashed.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"UPDATE importjob SET status = 'Running', attempts = 1, heartbeatat = {DateTime.UtcNow.AddHours(-1)} WHERE importjobid = {Guid.Parse(id)}");
        }

        // Instancia 2: mismo SQL y mismo almacén. Retoma el trabajo abandonado.
        await using var restarted = new ApiFactory(sql, settings: SmallBatches) { Database = database, ImportStorage = storage };
        using var client = restarted.ClientWithToken(await ApiFactory.LoginAsync(restarted.CreateClient(), "cajeroimp1", "Prueba2025X"));
        var job = await WaitAsync(client, id);

        Assert.Equal("Completed", job.GetProperty("status").GetString());
        Assert.Equal(300, job.GetProperty("processedRows").GetInt32());
        Assert.Equal(ExpectedClients(300).Created, job.GetProperty("createdRows").GetInt32());
        using var check = restarted.Services.CreateScope();
        Assert.Equal(2, await check.ServiceProvider.GetRequiredService<AppDbContext>().ImportJobs.Select(j => j.Attempts).SingleAsync());
        Directory.Delete(storage, recursive: true);
    }

    [Fact]
    public async Task Concurrent_uploads_with_overlapping_rows_create_each_client_once()
    {
        await using var factory = Factory(new() { ["Imports:Workers"] = "3" });
        using var cashier = await CashierAsync(factory);
        // A: índices 0-599; B: 300-899 (300 en común); C: 900-1199.
        var files = new[] { ClientsCsv(600, 106, 0), ClientsCsv(600, 106, 300), ClientsCsv(300, 106, 900) };

        var ids = await Task.WhenAll(files.Select((f, i) => UploadAsync(cashier, "clients", File(f, $"f{i}.csv"))));
        var jobs = await Task.WhenAll(ids.Select(id => WaitAsync(cashier, id)));

        Assert.All(jobs, j => Assert.Equal("Completed", j.GetProperty("status").GetString()));
        var expectedUnique = ExpectedClients(1_200).Created;
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(expectedUnique, await db.Clients.CountAsync(c => c.Identification.StartsWith("1106")));
        Assert.Equal(expectedUnique, jobs.Sum(j => j.GetProperty("createdRows").GetInt32()));
        Assert.Equal(1_500, jobs.Sum(j => j.GetProperty("processedRows").GetInt32()));
    }

    [Fact]
    public async Task Jobs_of_other_users_are_not_visible()
    {
        await using var factory = Factory();
        using var cashier = await CashierAsync(factory);
        using var other = await CashierAsync(factory, "cajeroimp2");
        var id = await UploadAsync(cashier, "clients", File(ClientsCsv(10, 107), "c.csv"));

        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/imports/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/imports/{id}/errors.csv")).StatusCode);
        Assert.Equal(0, (await other.GetFromJsonAsync<JsonElement>("/api/imports")).GetProperty("totalCount").GetInt32());
        using var admin = await factory.AdminClientAsync();
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync($"/api/imports/{id}")).StatusCode);
    }

    private sealed class FailOnce(int atBatch)
    {
        public int Batches;
        public bool Failed;
        public bool ShouldFail() => !Failed && Interlocked.Increment(ref Batches) == atBatch && (Failed = true);
    }

    private sealed class FlakyHandler(IImportHandler inner, FailOnce failures) : IImportHandler
    {
        public string Kind => inner.Kind;
        public void CheckHeaders(IReadOnlyCollection<string> headers) => inner.CheckHeaders(headers);
        public void Remember(SpreadsheetRow row, ImportState state) => inner.Remember(row, state);

        public async Task<BatchOutcome> AddBatchAsync(IReadOnlyList<SpreadsheetRow> rows, ImportState state, CancellationToken ct)
        {
            var outcome = await inner.AddBatchAsync(rows, state, ct);
            if (failures.ShouldFail()) throw new InvalidOperationException("Fallo simulado (p. ej. conexión perdida)");
            return outcome;
        }
    }
}
