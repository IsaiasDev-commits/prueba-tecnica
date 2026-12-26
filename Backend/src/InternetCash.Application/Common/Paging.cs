using InternetCash.Application.Dtos.Common;
using InternetCash.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Application.Common;

public static class Paging
{
    public const int DefaultPageSize = 20;
    public const int MaxPageSize = 100;

    /// <summary>Valida página y tamaño y lanza 400 si no son válidos.</summary>
    public static void EnsureValid(int page, int pageSize)
    {
        var errors = new RuleErrors();
        Validate(errors, page, pageSize);
        errors.ThrowIfAny();
    }

    public static void Validate(RuleErrors errors, int page, int pageSize)
    {
        if (page < 1) errors.Add("page", "La página debe ser 1 o mayor.");
        if (pageSize is < 1 or > MaxPageSize) errors.Add("pageSize", $"El tamaño de página debe estar entre 1 y {MaxPageSize}.");
    }

    /// <summary>Cuenta y lee una página; <paramref name="ordered"/> debe tener un orden total y estable.</summary>
    public static async Task<PagedResult<T>> ToPageAsync<T>(this IQueryable<T> ordered, int page, int pageSize, CancellationToken ct)
    {
        var total = await ordered.CountAsync(ct);
        var items = await ordered.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new PagedResult<T>(items, page, pageSize, total);
    }
}
