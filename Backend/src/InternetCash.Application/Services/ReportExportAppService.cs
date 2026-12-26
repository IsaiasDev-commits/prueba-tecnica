using System.Runtime.CompilerServices;
using System.Text.Json;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Reporting;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Services;

/// <summary>
/// Reportes exportables (CSV o XLSX) de pagos y turnos por rango de días de negocio. Las filas se leen de SQL en
/// streaming y se escriben a un archivo temporal que se borra al cerrarlo: la memoria no crece con el tamaño del
/// reporte y la respuesta lleva su longitud. Cada exportación queda auditada.
/// </summary>
public class ReportExportAppService
{
    /// <summary>Rango máximo en días (un trimestre): acota el tiempo de generación de cada solicitud.</summary>
    public const int MaxDays = 93;
    public const string DefaultFormat = "csv";

    private static readonly ReportColumn[] PaymentColumns =
    [
        new("N.º pago", ReportColumnKind.Integer, 10), new("Fecha", ReportColumnKind.DateTime, 18), new("Cliente", Width: 28),
        new("Identificación", Width: 15), new("Contrato", ReportColumnKind.Integer, 10), new("Servicio", Width: 22),
        new("Forma de pago", Width: 16), new("Monto", ReportColumnKind.Money, 12), new("Referencia", Width: 20),
        new("Caja", Width: 18), new("Cajero", Width: 16), new("Estado", Width: 10), new("Anulado el", ReportColumnKind.DateTime, 18),
        new("Motivo de anulación", Width: 30),
    ];

    private static readonly ReportColumn[] TurnColumns =
    [
        new("N.º turno", ReportColumnKind.Integer, 10), new("Turno", Width: 10), new("Día", ReportColumnKind.Date, 12),
        new("Creado", ReportColumnKind.DateTime, 18), new("Caja", Width: 18), new("Tipo de atención", Width: 24),
        new("Estado", Width: 14), new("Gestor", Width: 16), new("Cajero", Width: 16), new("Llamado", ReportColumnKind.DateTime, 18),
        new("Atendido", ReportColumnKind.DateTime, 18), new("Espera (min)", ReportColumnKind.Integer, 12),
    ];

    private readonly IAppDbContext _db;
    private readonly IClock _clock;
    private readonly IReadOnlyDictionary<string, ITabularWriter> _writers;

    public ReportExportAppService(IAppDbContext db, IClock clock, IEnumerable<ITabularWriter> writers)
    {
        _db = db;
        _clock = clock;
        _writers = writers.ToDictionary(w => w.Format, StringComparer.OrdinalIgnoreCase);
    }

    /// <summary>Pagos del rango por fecha de cobro, incluidos los anulados (marcados como tales).</summary>
    public Task<ExportFile> PaymentsAsync(ReportExportQuery query, CancellationToken ct = default) =>
        ExportAsync("pagos", "Pagos", query, PaymentColumns, PaymentRows, ct);

    /// <summary>Turnos del rango por día del turno, en todos sus estados.</summary>
    public Task<ExportFile> TurnsAsync(ReportExportQuery query, CancellationToken ct = default) =>
        ExportAsync("turnos", "Turnos", query, TurnColumns, TurnRows, ct);

    private async Task<ExportFile> ExportAsync(string report, string title, ReportExportQuery query, IReadOnlyList<ReportColumn> columns,
        Func<DateOnly, DateOnly, CancellationToken, IAsyncEnumerable<object?[]>> rows, CancellationToken ct)
    {
        var (from, to, writer) = Validate(query);
        var file = new FileStream(Path.Combine(Path.GetTempPath(), $"ic-report-{Guid.NewGuid():N}.tmp"), FileMode.CreateNew,
            FileAccess.ReadWrite, FileShare.None, 64 * 1024, FileOptions.DeleteOnClose | FileOptions.Asynchronous);
        try
        {
            var count = await writer.WriteAsync(file, $"{title} {from:yyyy-MM-dd} a {to:yyyy-MM-dd}", columns, rows(from, to, ct), ct);
            _db.AuditLogs.Add(AuditLog.Event(AuditActions.ReportExported, "Report", report,
                JsonSerializer.Serialize(new { from, to, format = writer.Format, rows = count })));
            await _db.SaveChangesAsync(ct);
            file.Position = 0;
            return new ExportFile(file, writer.ContentType, $"{report}-{from:yyyyMMdd}-{to:yyyyMMdd}.{writer.Extension}");
        }
        catch
        {
            await file.DisposeAsync();
            throw;
        }
    }

    private (DateOnly From, DateOnly To, ITabularWriter Writer) Validate(ReportExportQuery query)
    {
        var to = query.To ?? query.From ?? _clock.Today;
        var from = query.From ?? to;
        var errors = new RuleErrors();
        if (from > to) errors.Add("from", "La fecha inicial no puede ser posterior a la final.");
        else if (to.DayNumber - from.DayNumber + 1 > MaxDays) errors.Add("to", $"El rango no puede superar {MaxDays} días.");
        if (!_writers.TryGetValue(query.Format ?? DefaultFormat, out var writer))
            errors.Add("format", $"Formato no válido. Valores: {string.Join(", ", _writers.Keys.Order())}.");
        errors.ThrowIfAny();
        return (from, to, writer!);
    }

    private async IAsyncEnumerable<object?[]> PaymentRows(DateOnly from, DateOnly to, [EnumeratorCancellation] CancellationToken ct)
    {
        var (fromUtc, toUtc) = _clock.RangeUtc(from, to);
        var users = _db.Users.IgnoreQueryFilters();
        // IgnoreQueryFilters: entran los pagos anulados y los datos relacionados que se hayan eliminado después del cobro.
        // Los borrados lógicos sin anulación (datos anteriores a la anulación con motivo) se excluyen como en el resto de la aplicación.
        var source = _db.Payments.IgnoreQueryFilters().AsNoTracking()
            .Where(p => p.PaymentDate >= fromUtc && p.PaymentDate < toUtc && (!p.IsDeleted || p.VoidedAt != null))
            .OrderBy(p => p.PaymentDate).ThenBy(p => p.PaymentId)
            .Select(p => new
            {
                p.PaymentId,
                p.PaymentDate,
                p.Client!.Name,
                p.Client.LastName,
                p.Client.Identification,
                p.ContractId,
                p.Contract!.Service!.ServiceName,
                Method = p.MethodPayment!.Description,
                p.Amount,
                p.Reference,
                Cash = p.CashSession == null ? null : p.CashSession.Cash!.CashDescription,
                Cashier = users.Where(u => u.UserId == p.UserCashierId).Select(u => u.Username).FirstOrDefault(),
                p.VoidedAt,
                p.VoidReason,
            })
            .AsAsyncEnumerable().WithCancellation(ct);
        await foreach (var p in source)
        {
            yield return
            [
                p.PaymentId, _clock.ToLocal(p.PaymentDate), $"{p.Name} {p.LastName}", p.Identification, p.ContractId, p.ServiceName,
                p.Method, p.Amount, p.Reference, p.Cash, p.Cashier, p.VoidedAt is null ? "Vigente" : "Anulado",
                p.VoidedAt is { } v ? _clock.ToLocal(v) : null, p.VoidReason,
            ];
        }
    }

    private async IAsyncEnumerable<object?[]> TurnRows(DateOnly from, DateOnly to, [EnumeratorCancellation] CancellationToken ct)
    {
        // IgnoreQueryFilters con el filtro de turnos explícito: una caja o un usuario eliminados después no ocultan el turno.
        var source = _db.Turns.IgnoreQueryFilters().AsNoTracking()
            .Where(t => !t.IsDeleted && t.TurnDate >= from && t.TurnDate <= to)
            .OrderBy(t => t.TurnDate).ThenBy(t => t.Date).ThenBy(t => t.TurnId)
            .Select(t => new
            {
                t.TurnId,
                t.Description,
                t.TurnDate,
                t.Date,
                Cash = t.Cash!.CashDescription,
                Type = t.AttentionType!.Description,
                Status = t.Status!.Description,
                Gestor = t.UserGestor!.Username,
                Cashier = t.UserCashier == null ? null : t.UserCashier.Username,
                t.CalledAt,
                t.AttendedAt,
            })
            .AsAsyncEnumerable().WithCancellation(ct);
        await foreach (var t in source)
        {
            yield return
            [
                t.TurnId, t.Description, t.TurnDate, _clock.ToLocal(t.Date), t.Cash, t.Type, t.Status, t.Gestor, t.Cashier,
                t.CalledAt is { } c ? _clock.ToLocal(c) : null, t.AttendedAt is { } a ? _clock.ToLocal(a) : null,
                t.CalledAt is { } called ? (int)Math.Round((called - t.Date).TotalMinutes) : null,
            ];
        }
    }
}
