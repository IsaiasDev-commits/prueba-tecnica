namespace InternetCash.Application.Abstractions;

/// <summary>
/// Solicitudes de recuperación de contraseña pendientes de procesar en segundo plano
/// (búsqueda del usuario, creación del token y envío del correo).
/// </summary>
public interface IPasswordResetQueue
{
    void Enqueue(string email);
}
