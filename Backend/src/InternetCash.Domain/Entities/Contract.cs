using InternetCash.Domain.Exceptions;

namespace InternetCash.Domain.Entities;

/// <summary>
/// Contrato de servicio. Estados: VIG (nuevo) o REN (renovación tras cambio de servicio) son vigentes;
/// pasan a SUS (sustituido, en el procedimiento de cambio de servicio) o CAN (cancelado).
/// </summary>
public class Contract : ISoftDelete
{
    public int ContractId { get; set; }
    public DateTime StartDate { get; set; }
    public DateTime EndDate { get; set; }
    public int ServiceId { get; set; }
    public Service? Service { get; set; }
    public string StatusId { get; set; } = string.Empty;
    public StatusContract? Status { get; set; }
    public int ClientId { get; set; }
    public Client? Client { get; set; }
    public int MethodPaymentId { get; set; }
    public MethodPayment? MethodPayment { get; set; }
    public int? PreviousContractId { get; set; }
    public int UserCreate { get; set; }
    public DateTime CreationDate { get; set; }
    public bool IsDeleted { get; set; }
    public byte[] RowVersion { get; set; } = Array.Empty<byte>();

    public bool IsActive => ContractStatuses.ActiveStatuses.Contains(StatusId);

    /// <summary>Contratación: vigente desde <paramref name="now"/> durante <paramref name="termMonths"/> meses.</summary>
    public static Contract Open(int clientId, int serviceId, int methodPaymentId, int termMonths, int createdBy, DateTime now)
    {
        ValidateTerm(termMonths);
        return new Contract
        {
            StartDate = now,
            EndDate = now.AddMonths(termMonths),
            ServiceId = serviceId,
            StatusId = ContractStatuses.Current,
            ClientId = clientId,
            MethodPaymentId = methodPaymentId,
            UserCreate = createdBy,
            CreationDate = now
        };
    }

    public static void ValidateTerm(int termMonths)
    {
        if (termMonths is < BusinessLimits.MinContractTermMonths or > BusinessLimits.MaxContractTermMonths)
            throw new ValidationException("termMonths",
                $"El plazo debe estar entre {BusinessLimits.MinContractTermMonths} y {BusinessLimits.MaxContractTermMonths} meses.");
    }

    public void EnsureActive()
    {
        if (!IsActive) throw new BusinessRuleException("El contrato no está vigente.");
    }

    public void ChangePaymentMethod(int methodPaymentId)
    {
        EnsureActive();
        if (MethodPaymentId == methodPaymentId) throw new BusinessRuleException("El contrato ya tiene esa forma de pago.");
        MethodPaymentId = methodPaymentId;
    }

    /// <summary>Cancelación: estado CAN y fecha fin en <paramref name="now"/>.</summary>
    public void Cancel(DateTime now)
    {
        EnsureActive();
        StatusId = ContractStatuses.Cancelled;
        EndDate = now;
    }
}
