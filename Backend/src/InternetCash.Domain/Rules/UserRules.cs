using System.Text.RegularExpressions;

namespace InternetCash.Domain.Rules;

public static partial class UserRules
{
    [GeneratedRegex("^(?=.*[A-Za-z])(?=.*\\d)[A-Za-z\\d]{8,20}$")]
    private static partial Regex UsernameRegex();

    [GeneratedRegex("^(?=.*\\d)(?=.*[A-Z]).{8,30}$")]
    private static partial Regex PasswordRegex();

    public static string? ValidateUsername(string? username)
    {
        if (string.IsNullOrWhiteSpace(username)) return "El nombre de usuario es obligatorio.";
        if (username.Length < FieldLengths.Users.UsernameMin || username.Length > FieldLengths.Users.Username)
            return $"El nombre de usuario debe tener entre {FieldLengths.Users.UsernameMin} y {FieldLengths.Users.Username} caracteres.";
        if (!UsernameRegex().IsMatch(username))
            return "El nombre de usuario debe contener letras y al menos un número, sin caracteres especiales.";
        return null;
    }

    public static string? ValidatePassword(string? password)
    {
        if (string.IsNullOrEmpty(password)) return "La contraseña es obligatoria.";
        if (password.Length < FieldLengths.Users.PasswordMin || password.Length > FieldLengths.Users.PasswordMax)
            return $"La contraseña debe tener entre {FieldLengths.Users.PasswordMin} y {FieldLengths.Users.PasswordMax} caracteres.";
        if (!PasswordRegex().IsMatch(password))
            return "La contraseña debe contener al menos un número y una letra mayúscula.";
        return null;
    }

    public static string? ValidateFullName(string? fullName)
    {
        if (string.IsNullOrWhiteSpace(fullName)) return "El nombre completo es obligatorio.";
        if (fullName.Trim().Length > FieldLengths.Users.FullName)
            return $"El nombre completo no puede superar {FieldLengths.Users.FullName} caracteres.";
        return null;
    }
}
