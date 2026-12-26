namespace InternetCash.Domain.Entities;

/// <summary>Entidad con eliminación lógica.</summary>
public interface ISoftDelete
{
    bool IsDeleted { get; set; }
}
