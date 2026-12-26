using InternetCash.Domain;
using InternetCash.Domain.Rules;

namespace InternetCash.Application.Common;

/// <summary>Reglas de un usuario nuevo (sin la contraseña), compartidas por el alta individual y la importación.</summary>
internal static class NewUserValidation
{
    public const string DuplicateUser = "El nombre de usuario o correo ya existe.";
    public const string UsernameTaken = "El nombre de usuario ya existe.";
    public const string EmailTaken = "El correo ya está registrado.";

    public static readonly int[] ManageableRoles = [Roles.ManagerId, Roles.CashierId];

    public static void Validate(RuleErrors errors, string username, string? fullName, string email, int rolId)
    {
        errors.AddIf("username", UserRules.ValidateUsername(username));
        errors.AddIf("fullName", UserRules.ValidateFullName(fullName));
        errors.AddIf("email", CommonRules.ValidateEmail(email, FieldLengths.Users.Email));
        if (!ManageableRoles.Contains(rolId))
            errors.Add("rolId", "Solo se pueden crear usuarios con rol Gestor o Cajero.");
    }
}
