using InternetCash.Application.Abstractions;
using InternetCash.Application.Common;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Imports;

/// <summary>
/// Usuarios: columnas username, fullname, email, rol, sin contraseña (ADR 0006). Cada usuario recibe una invitación para
/// establecer la suya; un archivo con columna de contraseña se rechaza antes de guardarlo.
/// </summary>
public sealed class UserImportHandler(IAppDbContext db) : IImportHandler
{
    private const string Username = "username";
    private const string Email = "email";
    private static readonly string[][] Required = [["username", "usuario"], ["fullname", "nombre"], ["email", "correo"], ["rol"]];
    private static readonly string[] Forbidden = ["password", "contrasena", "clave"];

    public string Kind => ImportKinds.Users;

    public void CheckHeaders(IReadOnlyCollection<string> headers)
    {
        // Por contenido y no por igualdad: también «Contraseña temporal», «password1» o «clave_inicial».
        if (headers.Any(h => Forbidden.Any(f => h.Contains(f, StringComparison.Ordinal))))
            throw new BusinessRuleException(
                "El archivo no debe incluir contraseñas: cada usuario recibe un correo para establecer la suya. " +
                "Quite la columna de contraseña y vuelva a cargarlo.");
        ImportHeaders.Require(headers, Required);
    }

    public void Remember(SpreadsheetRow row, ImportState state)
    {
        state.Seen(Username).Add(row.Value("username", "usuario"));
        state.Seen(Email).Add(row.Value("email", "correo"));
    }

    public async Task<BatchOutcome> AddBatchAsync(IReadOnlyList<SpreadsheetRow> rows, ImportState state, CancellationToken ct)
    {
        var roles = await db.Roles.AsNoTracking().ToDictionaryAsync(r => r.RolName.ToUpperInvariant(), r => r.RolId, ct);
        var candidates = new List<(int Row, string Username, string FullName, string Email, int RolId)>();
        var errors = new List<(int, string)>();
        foreach (var row in rows)
        {
            var rolText = row.Value("rol").ToUpperInvariant();
            var rolId = int.TryParse(rolText, out var parsed) ? parsed : roles.GetValueOrDefault(rolText);
            var (username, fullName, email) = (row.Value("username", "usuario"), row.Value("fullname", "nombre"), row.Value("email", "correo"));
            var invalid = new RuleErrors();
            NewUserValidation.Validate(invalid, username, fullName, email, rolId);
            if (invalid.HasErrors) errors.Add((row.RowNumber, ImportHeaders.Join(invalid)));
            else candidates.Add((row.RowNumber, username, fullName.Trim(), email, rolId));
        }

        var usernames = candidates.Select(c => c.Username).Distinct().ToList();
        var emails = candidates.Select(c => c.Email).Distinct().ToList();
        var takenUsernames = (await db.Users.IgnoreQueryFilters().Where(u => usernames.Contains(u.Username)).Select(u => u.Username).ToListAsync(ct))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var takenEmails = (await db.Users.Where(u => emails.Contains(u.Email)).Select(u => u.Email).ToListAsync(ct))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var seenUsernames = state.Seen(Username);
        var seenEmails = state.Seen(Email);
        var batchUsernames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var batchEmails = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var keys = new List<(string, string)>();
        var createdByAdmin = state.OwnerRolId == Roles.AdminId; // como en el alta individual: el gestor requiere aprobación
        var created = 0;
        foreach (var c in candidates)
        {
            var messages = new List<string>();
            if (takenUsernames.Contains(c.Username)) messages.Add(NewUserValidation.UsernameTaken);
            else if (seenUsernames.Contains(c.Username) || batchUsernames.Contains(c.Username)) messages.Add("El nombre de usuario está repetido en el archivo.");
            if (takenEmails.Contains(c.Email)) messages.Add(NewUserValidation.EmailTaken);
            else if (seenEmails.Contains(c.Email) || batchEmails.Contains(c.Email)) messages.Add("El correo está repetido en el archivo.");
            if (messages.Count > 0) { errors.Add((c.Row, string.Join(" ", messages))); continue; }

            batchUsernames.Add(c.Username);
            batchEmails.Add(c.Email);
            var user = User.Register(c.Username, c.FullName, c.Email, User.NoPassword, c.RolId, state.OwnerId, createdByAdmin, state.Now);
            db.Users.Add(user);
            db.UserInvitations.Add(UserInvitation.For(user, state.Now));
            keys.Add((Username, c.Username));
            keys.Add((Email, c.Email));
            created++;
        }
        return new BatchOutcome(created, errors, keys);
    }
}
