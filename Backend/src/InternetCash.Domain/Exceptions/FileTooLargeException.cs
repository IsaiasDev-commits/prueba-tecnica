namespace InternetCash.Domain.Exceptions;

/// <summary>El archivo enviado supera el tamaño permitido (413).</summary>
public class FileTooLargeException(long maxBytes)
    : AppException($"El archivo supera el máximo de {maxBytes / (1024 * 1024)} MB.");
