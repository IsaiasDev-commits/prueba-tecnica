using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Application.Dtos.Clients;
using InternetCash.Domain;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Imports;

/// <summary>Clientes: columnas nombres, apellidos, identificacion, correo, telefono, direccion, referencia (o en inglés).</summary>
public sealed class ClientImportHandler(IAppDbContext db) : IImportHandler
{
    private const string Identification = "identification";
    private static readonly string[][] Required =
    [
        ["name", "nombres"], ["lastname", "apellidos"], ["identification", "identificacion"], ["email", "correo"],
        ["phonenumber", "telefono"], ["address", "direccion"], ["referenceaddress", "referencia"],
    ];

    public string Kind => ImportKinds.Clients;

    public void CheckHeaders(IReadOnlyCollection<string> headers) => ImportHeaders.Require(headers, Required);

    public void Remember(SpreadsheetRow row, ImportState state) =>
        state.Seen(Identification).Add(row.Value("identification", "identificacion"));

    public async Task<BatchOutcome> AddBatchAsync(IReadOnlyList<SpreadsheetRow> rows, ImportState state, CancellationToken ct)
    {
        var candidates = new List<(SpreadsheetRow Row, ClientRequest Request)>();
        var errors = new List<(int, string)>();
        foreach (var row in rows)
        {
            var request = new ClientRequest(
                row.Value("name", "nombres"), row.Value("lastname", "apellidos"), row.Value("identification", "identificacion"),
                row.Value("email", "correo"), row.Value("phonenumber", "telefono"), row.Value("address", "direccion"),
                row.Value("referenceaddress", "referencia"));
            var invalid = ClientValidation.Validate(request);
            if (invalid.HasErrors) errors.Add((row.RowNumber, ImportHeaders.Join(invalid)));
            else candidates.Add((row, request));
        }

        // Una sola consulta de duplicados por lote, no una por fila.
        var ids = candidates.Select(c => c.Request.Identification).Distinct().ToList();
        var existing = (await db.Clients.IgnoreQueryFilters().Where(c => ids.Contains(c.Identification))
            .Select(c => c.Identification).ToListAsync(ct)).ToHashSet();

        var seen = state.Seen(Identification);
        var inBatch = new HashSet<string>();
        var keys = new List<(string, string)>();
        var created = 0;
        foreach (var (row, request) in candidates)
        {
            var id = request.Identification;
            if (existing.Contains(id)) { errors.Add((row.RowNumber, ClientValidation.DuplicateIdentification)); continue; }
            if (seen.Contains(id) || !inBatch.Add(id)) { errors.Add((row.RowNumber, "La identificación está repetida en el archivo.")); continue; }
            db.Clients.Add(ClientValidation.Create(request, state.OwnerId, state.Now));
            keys.Add((Identification, id));
            created++;
        }
        return new BatchOutcome(created, errors, keys);
    }
}
