namespace InternetCash.Application.Dtos.Common;

/// <summary>Página de resultados (ADR 0007).</summary>
public record PagedResult<T>(IReadOnlyList<T> Items, int Page, int PageSize, int TotalCount);
