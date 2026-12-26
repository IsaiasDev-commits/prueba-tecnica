using InternetCash.Domain.Exceptions;

namespace InternetCash.Domain.Entities;

/// <summary>
/// Turno de atención. Máquina de estados: PEN → EAT → ATE, con anulación (ANU) desde PEN o EAT
/// y devolución a la cola (EAT → PEN) cuando se cierra la caja del cajero.
/// Las transiciones solo se hacen con los métodos de esta clase (lo verifica <c>DomainEncapsulationTests</c>).
/// </summary>
public class Turn : ISoftDelete
{
    public int TurnId { get; set; }
    public string Description { get; set; } = string.Empty;
    public DateTime Date { get; set; }
    public DateOnly TurnDate { get; set; }
    public int CashId { get; set; }
    public Cash? Cash { get; set; }
    public int UserGestorId { get; set; }
    public User? UserGestor { get; set; }
    public string AttentionTypeId { get; set; } = string.Empty;
    public AttentionType? AttentionType { get; set; }
    public string StatusId { get; set; } = string.Empty;
    public AttentionStatus? Status { get; set; }
    public int? UserCashierId { get; set; }
    public User? UserCashier { get; set; }
    public DateTime? CalledAt { get; set; }
    public DateTime? AttendedAt { get; set; }
    public bool IsDeleted { get; set; }
    public byte[] RowVersion { get; set; } = Array.Empty<byte>();
    public ICollection<Attention> Attentions { get; set; } = new List<Attention>();

    public bool IsPending => StatusId == TurnStatuses.Pending;
    public bool IsFinished => StatusId is TurnStatuses.Attended or TurnStatuses.Cancelled;
    public bool IsAttendedBy(int cashierId) => StatusId == TurnStatuses.InAttention && UserCashierId == cashierId;

    /// <summary>El cajero llama el turno (PEN → EAT).</summary>
    public void Call(int cashierId, DateTime now)
    {
        if (!IsPending) throw new BusinessRuleException("El turno ya fue llamado o finalizado.");
        StatusId = TurnStatuses.InAttention;
        UserCashierId = cashierId;
        CalledAt = now;
    }

    /// <summary>El cajero que lo atiende lo finaliza (EAT → ATE).</summary>
    public void Finish(int cashierId, DateTime now)
    {
        EnsureAttendedBy(cashierId);
        StatusId = TurnStatuses.Attended;
        AttendedAt = now;
    }

    /// <summary>Exige que el turno esté en atención por <paramref name="cashierId"/>.</summary>
    public void EnsureAttendedBy(int cashierId)
    {
        if (!IsAttendedBy(cashierId)) throw new BusinessRuleException($"El turno {Description} no está siendo atendido por usted.");
    }

    /// <summary>Anulación por el cajero (cliente no se presentó): pendiente, o en atención por él mismo.</summary>
    public void CancelByCashier(int cashierId)
    {
        if (IsFinished) throw new BusinessRuleException("El turno ya fue finalizado.");
        if (StatusId == TurnStatuses.InAttention && UserCashierId != cashierId)
            throw new BusinessRuleException("El turno está siendo atendido por otro cajero.");
        UserCashierId ??= cashierId;
        StatusId = TurnStatuses.Cancelled;
    }

    /// <summary>Anulación por gestor o administrador: solo turnos pendientes (no tienen la caja).</summary>
    public void CancelBySupervisor()
    {
        if (IsFinished) throw new BusinessRuleException("El turno ya fue finalizado.");
        if (!IsPending) throw new BusinessRuleException("El turno está siendo atendido por un cajero; solo él puede anularlo.");
        StatusId = TurnStatuses.Cancelled;
    }

    /// <summary>Reasigna un turno pendiente a otra caja.</summary>
    public void ReassignTo(int cashId)
    {
        if (!IsPending) throw new BusinessRuleException("Solo se pueden modificar turnos pendientes.");
        CashId = cashId;
    }

    /// <summary>Eliminación lógica de un turno pendiente (queda anulado).</summary>
    public void Delete()
    {
        if (!IsPending) throw new BusinessRuleException("Solo se pueden eliminar turnos pendientes.");
        IsDeleted = true;
        StatusId = TurnStatuses.Cancelled;
    }

    /// <summary>Devuelve a la cola un turno en atención cuyo cajero cerró la caja o la sesión (EAT → PEN).</summary>
    public void ReturnToQueue()
    {
        if (StatusId != TurnStatuses.InAttention) return;
        StatusId = TurnStatuses.Pending;
        UserCashierId = null;
        CalledAt = null;
    }
}
