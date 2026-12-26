using System.Net;
using System.Security.Cryptography;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Services;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InternetCash.Application.Imports;

/// <summary>
/// Prepara el correo de invitación de un usuario cargado en lote: genera el token en ese momento (en la base de datos
/// solo queda su hash) y registra el resultado del envío con reintentos espaciados.
/// </summary>
public sealed class InvitationService(IAppDbContext db, IClock clock, IOptions<AppOptions> app, IOptions<ImportOptions> imports)
{
    private static readonly TimeSpan[] Backoff = [TimeSpan.FromMinutes(1), TimeSpan.FromMinutes(5), TimeSpan.FromMinutes(30), TimeSpan.FromHours(2)];

    /// <summary>Correo listo para enviar, o null si la invitación ya no aplica (queda cancelada).</summary>
    public async Task<InvitationEmail?> PrepareAsync(int invitationId, CancellationToken ct)
    {
        var invitation = await db.UserInvitations.Include(i => i.User).FirstAsync(i => i.UserInvitationId == invitationId, ct);
        var user = invitation.User;
        if (invitation.Status != InvitationStatuses.Pending) return null;
        if (user is null || user.IsDeleted || user.HasPassword || user.StatusId is UserStatuses.Inactive or UserStatuses.Blocked)
        {
            invitation.Status = InvitationStatuses.Cancelled;
            await db.SaveChangesAsync(ct);
            return null;
        }

        var now = clock.UtcNow;
        var hours = imports.Value.InvitationHours;
        foreach (var previous in await db.PasswordResets.Where(p => p.UserId == user.UserId && p.UsedAt == null).ToListAsync(ct))
            previous.UsedAt = now; // un reintento invalida el enlace del intento anterior
        var rawToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        db.PasswordResets.Add(new PasswordReset
        {
            UserId = user.UserId,
            TokenHash = AuthAppService.HashToken(rawToken),
            CreatedAt = now,
            ExpiresAt = now.AddHours(hours),
        });
        await db.SaveChangesAsync(ct);

        var link = $"{app.Value.FrontendUrl.TrimEnd('/')}/auth/reset-password#token={rawToken}";
        var pending = user.StatusId == UserStatuses.Pending
            ? "<p>Su cuenta podrá usarse cuando un administrador la apruebe.</p>"
            : string.Empty;
        var body = $"""
            <p>Hola <strong>{WebUtility.HtmlEncode(user.FullName)}</strong>,</p>
            <p>Se creó su usuario <strong>{WebUtility.HtmlEncode(user.Username)}</strong> en InternetCash.</p>
            <p><a href="{link}">Establezca su contraseña aquí</a>. El enlace expira en {hours} horas; después puede usar
            «¿Olvidó su contraseña?» en la pantalla de inicio de sesión.</p>
            {pending}
            """;
        return new InvitationEmail(user.Email, "Bienvenido a InternetCash: establezca su contraseña", body);
    }

    public async Task MarkSentAsync(int invitationId, CancellationToken ct)
    {
        var invitation = await db.UserInvitations.FirstAsync(i => i.UserInvitationId == invitationId, ct);
        invitation.Status = InvitationStatuses.Sent;
        invitation.SentAt = clock.UtcNow;
        invitation.Attempts++;
        invitation.LastError = null;
        await db.SaveChangesAsync(ct);
    }

    public async Task MarkFailedAsync(int invitationId, string error, CancellationToken ct)
    {
        var invitation = await db.UserInvitations.FirstAsync(i => i.UserInvitationId == invitationId, ct);
        invitation.Attempts++;
        invitation.ClaimedAt = null;
        invitation.LastError = error.Length <= FieldLengths.Imports.InvitationError ? error : error[..FieldLengths.Imports.InvitationError];
        if (invitation.Attempts >= imports.Value.InvitationMaxAttempts) invitation.Status = InvitationStatuses.Failed;
        else invitation.NextAttemptAt = clock.UtcNow + Backoff[Math.Min(invitation.Attempts - 1, Backoff.Length - 1)];
        await db.SaveChangesAsync(ct);
    }
}
