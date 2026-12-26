namespace InternetCash.Api.Infrastructure;

/// <summary>Orígenes del frontend (configuración <c>Cors:Origins</c>).</summary>
public sealed record AllowedOrigins(IReadOnlyCollection<string> Values);
