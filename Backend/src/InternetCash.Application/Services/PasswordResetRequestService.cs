using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Auth;
using InternetCash.Domain.Rules;

namespace InternetCash.Application.Services;

/// <summary>
/// Atiende «olvidé mi contraseña» sin revelar si el correo está registrado: la petición solo valida el
/// formato y encola; todo lo que depende de que el usuario exista (consulta, token, correo) ocurre después, en
/// segundo plano, mediante <see cref="AuthAppService.ForgotPasswordAsync"/>. Así el tiempo de respuesta y el
/// resultado son los mismos exista o no.
/// </summary>
public class PasswordResetRequestService(IPasswordResetQueue queue)
{
    public void Request(ForgotPasswordRequest request)
    {
        var errors = new RuleErrors();
        errors.AddIf("email", CommonRules.ValidateEmail(request.Email));
        errors.ThrowIfAny();
        queue.Enqueue(request.Email.Trim());
    }
}
