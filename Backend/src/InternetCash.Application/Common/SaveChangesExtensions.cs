using InternetCash.Application.Abstractions;
using InternetCash.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Common;

/// <summary>
/// Guardado con traducción de los conflictos de base de datos a <see cref="ConflictException"/> (HTTP 409),
/// para que una carrera concurrente no termine en un 500.
/// </summary>
internal static class SaveChangesExtensions
{
    /// <summary>
    /// Guarda los cambios; si un índice único rechaza la escritura (otra petición registró el mismo valor entre la
    /// validación y el guardado) responde con <paramref name="conflictMessage"/>.
    /// </summary>
    public static async Task SaveUniqueAsync(this IAppDbContext db, string conflictMessage, CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (UniqueConstraintViolationException)
        {
            throw new ConflictException(conflictMessage);
        }
    }

    /// <summary>
    /// Guarda los cambios; si el token de concurrencia (rowversion) no coincide, el registro fue modificado por otra
    /// operación y se responde con <paramref name="conflictMessage"/>.
    /// </summary>
    public static async Task SaveConcurrentAsync(this IAppDbContext db, string conflictMessage, CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new ConflictException(conflictMessage);
        }
    }
}
