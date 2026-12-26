using InternetCash.Domain.Exceptions;

namespace InternetCash.Domain.Entities;

/// <summary>
/// Usuario del sistema. Estados: PEN (registrado por un gestor) → ACT por aprobación o INA por rechazo;
/// ACT ⇄ INA/BLO por el administrador; ACT → BLO al agotar <see cref="SecurityPolicy.MaxFailedAttempts"/> intentos.
/// </summary>
public class User : ISoftDelete
{
    public int UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    /// <summary>Hash BCrypt de la contraseña.</summary>
    public string Password { get; set; } = string.Empty;
    public int RolId { get; set; }
    public Rol? Rol { get; set; }
    public DateTime CreationDate { get; set; }
    public int? UserCreate { get; set; }
    public int? UserApproval { get; set; }
    public DateTime? DateApproval { get; set; }
    public string StatusId { get; set; } = string.Empty;
    public UserStatus? Status { get; set; }
    public int FailedAttempts { get; set; }
    public DateTime? LastLogin { get; set; }
    public bool IsDeleted { get; set; }
    public ICollection<UserCash> UserCashes { get; set; } = new List<UserCash>();

    public bool IsBlocked => StatusId == UserStatuses.Blocked;
    public bool IsPending => StatusId == UserStatuses.Pending;
    /// <summary>Intentos agotados (una cuenta pendiente o inactiva no se bloquea, pero tampoco admite más intentos).</summary>
    public bool HasExhaustedAttempts => FailedAttempts >= SecurityPolicy.MaxFailedAttempts;

    /// <summary>
    /// Alta de un usuario. Si lo registra un administrador queda aprobado; si lo registra un gestor queda pendiente.
    /// </summary>
    /// <summary>
    /// Valor de contraseña que no corresponde a ningún hash: el usuario no puede iniciar sesión hasta establecer la
    /// suya con el enlace de invitación (cargas masivas).
    /// </summary>
    public const string NoPassword = "!";

    public bool HasPassword => Password != NoPassword;

    public static User Register(string username, string fullName, string email, string passwordHash, int rolId,
        int createdBy, bool createdByAdmin, DateTime now) => new()
        {
            Username = username,
            FullName = fullName,
            Email = email,
            Password = passwordHash,
            RolId = rolId,
            CreationDate = now,
            UserCreate = createdBy,
            StatusId = createdByAdmin ? UserStatuses.Active : UserStatuses.Pending,
            UserApproval = createdByAdmin ? createdBy : null,
            DateApproval = createdByAdmin ? now : null
        };

    /// <summary>Registra un intento fallido; devuelve true si con él la cuenta activa queda bloqueada.</summary>
    public bool RegisterFailedLogin()
    {
        FailedAttempts++;
        if (StatusId != UserStatuses.Active || !HasExhaustedAttempts) return false;
        StatusId = UserStatuses.Blocked;
        return true;
    }

    public void RegisterSuccessfulLogin(DateTime now)
    {
        FailedAttempts = 0;
        LastLogin = now;
    }

    /// <summary>Nueva contraseña por recuperación: reinicia los intentos y desbloquea la cuenta.</summary>
    public void ResetPassword(string passwordHash)
    {
        Password = passwordHash;
        FailedAttempts = 0;
        if (IsBlocked) StatusId = UserStatuses.Active;
    }

    /// <summary>Cambio de estado por el administrador (ACT, INA o BLO). Reactivar reinicia los intentos.</summary>
    public void ChangeStatus(string statusId)
    {
        if (IsPending) throw new BusinessRuleException("El usuario está pendiente de aprobación; apruébelo o recházelo primero.");
        StatusId = statusId;
        if (statusId == UserStatuses.Active) FailedAttempts = 0;
    }

    public void Approve(int approverId, DateTime now)
    {
        EnsurePending();
        StatusId = UserStatuses.Active;
        FailedAttempts = 0; // como al reactivar: los intentos fallidos mientras estaba pendiente no se heredan
        UserApproval = approverId;
        DateApproval = now;
    }

    /// <summary>Rechazo: queda inactivo y eliminado lógicamente.</summary>
    public void Reject(int approverId, DateTime now)
    {
        EnsurePending();
        StatusId = UserStatuses.Inactive;
        UserApproval = approverId;
        DateApproval = now;
        IsDeleted = true;
    }

    public void Delete()
    {
        IsDeleted = true;
        StatusId = UserStatuses.Inactive;
    }

    private void EnsurePending()
    {
        if (!IsPending) throw new BusinessRuleException("El usuario no está pendiente de aprobación.");
    }
}
