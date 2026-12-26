using InternetCash.Application.Dtos.Clients;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Rules;

namespace InternetCash.Application.Common;

/// <summary>Reglas de un cliente nuevo o editado, compartidas por el alta individual y la importación.</summary>
internal static class ClientValidation
{
    public const string DuplicateIdentification = "Ya existe un cliente registrado con esa identificación.";

    /// <summary>Errores de formato (sin consultar la base de datos).</summary>
    public static RuleErrors Validate(ClientRequest r)
    {
        var errors = new RuleErrors();
        errors.AddIf("name", CommonRules.ValidateRequired(r.Name, "El nombre", FieldLengths.Clients.Name));
        errors.AddIf("lastName", CommonRules.ValidateRequired(r.LastName, "El apellido", FieldLengths.Clients.LastName));
        errors.AddIf("identification", ClientRules.ValidateIdentification(r.Identification?.Trim()));
        errors.AddIf("email", CommonRules.ValidateEmail(r.Email?.Trim(), FieldLengths.Clients.Email));
        errors.AddIf("phoneNumber", ClientRules.ValidatePhone(r.PhoneNumber?.Trim()));
        errors.AddIf("address", ClientRules.ValidateAddress(r.Address, "La dirección"));
        errors.AddIf("referenceAddress", ClientRules.ValidateAddress(r.ReferenceAddress, "La referencia de la dirección"));
        return errors;
    }

    public static Client Create(ClientRequest r, int createdBy, DateTime now) => new()
    {
        Name = r.Name.Trim(),
        LastName = r.LastName.Trim(),
        Identification = r.Identification.Trim(),
        Email = r.Email!.Trim(),
        PhoneNumber = r.PhoneNumber!.Trim(),
        Address = r.Address.Trim(),
        ReferenceAddress = r.ReferenceAddress.Trim(),
        Active = true,
        CreationDate = now,
        UserCreate = createdBy
    };
}
