namespace InternetCash.Domain.Entities;

public class AttentionType : ISoftDelete
{
    /// <summary>Prefijo de 2 letras mayúsculas usado en el código del turno.</summary>
    public string AttentionTypeId { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public bool IsDeleted { get; set; }
}
