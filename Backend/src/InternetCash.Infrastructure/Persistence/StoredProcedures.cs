using System.Reflection;
using System.Text.RegularExpressions;
using InternetCash.Application.Abstractions;
using InternetCash.Domain.Exceptions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Infrastructure.Persistence;

/// <summary>Invoca los stored procedures / funciones mediante EF Core.</summary>
public class StoredProcedures : IStoredProcedures
{
    private readonly AppDbContext _db;

    public StoredProcedures(AppDbContext db) => _db = db;

    public Task AssignUserToCashAsync(int cashId, int userId, int assignedBy, CancellationToken ct = default) =>
        Run(() => _db.Database.ExecuteSqlInterpolatedAsync(
            $"EXEC dbo.sp_assign_user_cash @cashid={cashId}, @userid={userId}, @assignedby={assignedBy}", ct));

    public Task<int> OpenCashSessionAsync(int cashId, int userId, int staleMinutes, CancellationToken ct = default) =>
        Scalar(_db.Database.SqlQuery<int>(
            $"EXEC dbo.sp_open_cash_session @cashid={cashId}, @userid={userId}, @staleminutes={staleMinutes}"), ct);

    public Task<int> CreateTurnAsync(int cashId, string attentionTypeId, int gestorId, DateOnly turnDate, DateTime createdAt,
        CancellationToken ct = default)
    {
        var date = turnDate.ToDateTime(TimeOnly.MinValue);
        return Scalar(_db.Database.SqlQuery<int>(
            $"EXEC dbo.sp_create_turn @cashid={cashId}, @attentiontypeid={attentionTypeId}, @gestorid={gestorId}, @turndate={date}, @createdat={createdAt}"), ct);
    }

    public Task<int> ChangeContractServiceAsync(int contractId, int newServiceId, int userId, DateTime changeDate,
        CancellationToken ct = default) =>
        Scalar(_db.Database.SqlQuery<int>(
            $"EXEC dbo.sp_change_contract_service @contractid={contractId}, @newserviceid={newServiceId}, @userid={userId}, @changedate={changeDate}"), ct);

    public Task<int> TurnsAttendedAsync(int userId, string roleName, DateTime fromUtc, DateTime toUtc, CancellationToken ct = default) =>
        Scalar(_db.Database.SqlQuery<int>(
            $"SELECT dbo.fn_turns_attended({userId}, {roleName}, {fromUtc}, {toUtc}) AS [Value]"), ct);

    public async Task<bool> LockCashSessionAsync(int cashId, int userId, DateTime now, CancellationToken ct = default)
    {
        if (_db.Database.CurrentTransaction is null)
            throw new InvalidOperationException("LockCashSessionAsync debe ejecutarse dentro de una transacción.");
        // El UPDATE toma un bloqueo exclusivo sobre la fila que se mantiene hasta el commit:
        // un cierre de caja / logout concurrente espera a que la operación termine.
        var rows = await _db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE dbo.cashsession SET lastactivity = {now} WHERE cash_cashid = {cashId} AND user_userid = {userId} AND enddate IS NULL", ct);
        return rows == 1;
    }

    public async Task LockUserAsync(int userId, CancellationToken ct = default)
    {
        if (_db.Database.CurrentTransaction is null)
            throw new InvalidOperationException("LockUserAsync debe ejecutarse dentro de una transacción.");
        // UPDLOCK + HOLDLOCK: los demás inicios de sesión del mismo usuario esperan hasta el commit.
        await _db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT userid FROM dbo.[user] WITH (UPDLOCK, HOLDLOCK, ROWLOCK) WHERE userid = {userId}", ct);
    }

    private static async Task<int> Scalar(IQueryable<int> query, CancellationToken ct)
    {
        // Sin composición: EF ejecuta el EXEC tal cual y lee la columna Value.
        var result = await Run(async () => (await query.AsAsyncEnumerable().ToListAsync(ct)).FirstOrDefault());
        return result;
    }

    private static async Task<T> Run<T>(Func<Task<T>> action)
    {
        try
        {
            return await action();
        }
        catch (SqlException ex) when (ex.Number is >= 50000 and < 60000)
        {
            throw ex.Number switch
            {
                50013 or 50014 or 50003 or 50004 => new ConflictException(ex.Message),
                50031 => new NotFoundException(ex.Message),
                _ => new BusinessRuleException(ex.Message)
            };
        }
        catch (SqlException ex) when (ex.Number is 2601 or 2627)
        {
            throw new ConflictException("La operación entró en conflicto con otra operación concurrente. Intente nuevamente.");
        }
    }
}

internal static class AsyncEnumerableExtensions
{
    public static async Task<List<T>> ToListAsync<T>(this IAsyncEnumerable<T> source, CancellationToken ct)
    {
        var list = new List<T>();
        await foreach (var item in source.WithCancellation(ct)) list.Add(item);
        return list;
    }
}

/// <summary>Lee el script embebido de stored procedures y lo separa en lotes (GO).</summary>
public static class StoredProcedureScript
{
    public static IReadOnlyList<string> Batches()
    {
        using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("InternetCash.StoredProcedures.sql")
                           ?? throw new InvalidOperationException("No se encontró el script de stored procedures embebido.");
        using var reader = new StreamReader(stream);
        var script = reader.ReadToEnd();
        return Regex.Split(script, @"^\s*GO\s*$", RegexOptions.Multiline | RegexOptions.IgnoreCase)
            .Select(b => b.Trim())
            .Where(b => b.Length > 0 && Regex.IsMatch(b, @"\bCREATE\b", RegexOptions.IgnoreCase))
            .ToList();
    }
}
