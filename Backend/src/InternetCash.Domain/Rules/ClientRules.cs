using System.Text.RegularExpressions;
using InternetCash.Domain.ValueObjects;

namespace InternetCash.Domain.Rules;

public static partial class ClientRules
{
    [GeneratedRegex("^09\\d{8,11}$")]
    private static partial Regex PhoneRegex();

    public static string? ValidateIdentification(string? identification) => Identification.Validate(identification);

    public static string? ValidatePhone(string? phone)
    {
        if (string.IsNullOrWhiteSpace(phone)) return "El teléfono es obligatorio.";
        if (!PhoneRegex().IsMatch(phone))
            return "El teléfono debe contener solo números, iniciar con 09 y tener entre 10 y 13 dígitos.";
        return null;
    }

    public static string? ValidateAddress(string? address, string label)
    {
        if (string.IsNullOrWhiteSpace(address)) return $"{label} es obligatoria.";
        var length = address.Trim().Length;
        if (length < FieldLengths.Clients.AddressMin || length > FieldLengths.Clients.Address)
            return $"{label} debe tener entre {FieldLengths.Clients.AddressMin} y {FieldLengths.Clients.Address} caracteres.";
        return null;
    }
}
