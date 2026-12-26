namespace InternetCash.Application.Dtos.Imports;

/// <summary>Resultado de encolar: <see cref="Created"/> es falso si el mismo archivo ya estaba cargado (idempotencia).</summary>
public record EnqueueResult(ImportJobDto Job, bool Created);
