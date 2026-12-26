namespace InternetCash.Domain;

/// <summary>
/// Longitudes máximas de los campos. Fuente única para la validación (Application/Domain) y para el esquema
/// (configuraciones de EF Core): si cambian, la validación y la columna cambian juntas.
/// </summary>
public static class FieldLengths
{
    public static class Imports
    {
        public const int Kind = 20;
        public const int Status = 20;
        public const int FileName = 260;
        public const int Sha256 = 64;
        public const int StoredFileName = 80;
        public const int FailureReason = 500;
        public const int ErrorMessage = 1000;
        public const int InvitationError = 500;
    }

    public static class Audit
    {
        public const int Action = 60;
        public const int EntityType = 50;
        public const int EntityId = 50;
        public const int Details = 4000;
        public const int CorrelationId = 64;
    }

    /// <summary>Códigos de catálogo (estados y tipos de atención: ACT, PEN, AC…).</summary>
    public const int CatalogCode = 3;
    public const int CatalogDescription = 50;

    public static class Users
    {
        public const int UsernameMin = 8;
        public const int Username = 20;
        public const int FullName = 100;
        public const int Email = 100;
        /// <summary>Hash BCrypt (60 caracteres) con margen para otro algoritmo.</summary>
        public const int PasswordHash = 100;
        /// <summary>Política de contraseña en claro (antes del hash).</summary>
        public const int PasswordMin = 8;
        public const int PasswordMax = 30;
        public const int RolName = 50;
        public const int IpAddress = 64;
        /// <summary>SHA-256 en hexadecimal.</summary>
        public const int ResetTokenHash = 64;
    }

    public static class Clients
    {
        public const int Name = 50;
        public const int LastName = 50;
        public const int Identification = 13;
        public const int Email = 120;
        public const int PhoneNumber = 13;
        public const int AddressMin = 20;
        public const int Address = 100;
    }

    public static class Cashes
    {
        public const int Description = 50;
        /// <summary>Observación del arqueo al cerrar la caja.</summary>
        public const int CloseNote = 500;
    }

    public static class Turns
    {
        /// <summary>Código del turno: 2 letras + 4 dígitos (AC0001) con margen de un carácter.</summary>
        public const int Code = 7;
        public const int AttentionStatusDescription = 30;
        public const int AttentionTypeDescription = 100;
        public const int AttentionDetail = 500;
    }

    public static class Services
    {
        public const int Name = 100;
        public const int Description = 150;
        public const int DeviceName = 50;
    }

    public static class Contracts
    {
        public const int CancellationReason = 400;
    }

    public static class Payments
    {
        public const int MethodDescription = 50;
        public const int Reference = 100;
        public const int VoidReason = 250;
        public const int IdempotencyKey = 64;
    }

    public static class Menus
    {
        public const int Title = 50;
        public const int Route = 100;
        public const int Icon = 50;
    }
}
