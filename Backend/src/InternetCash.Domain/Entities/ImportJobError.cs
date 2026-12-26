namespace InternetCash.Domain.Entities;

/// <summary>Fila rechazada de una importación, con el número de fila del archivo.</summary>
public class ImportJobError
{
    public long ImportJobErrorId { get; set; }
    public Guid ImportJobId { get; set; }
    public int RowNumber { get; set; }
    public string Message { get; set; } = string.Empty;
}
