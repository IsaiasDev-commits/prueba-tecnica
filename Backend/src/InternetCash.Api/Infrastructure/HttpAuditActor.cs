using InternetCash.Application.Abstractions;
using InternetCash.Infrastructure.Services.Security;

namespace InternetCash.Api.Infrastructure;

/// <summary>Usuario, IP y correlación de la petición; en segundo plano (sin petición), los de <see cref="ActorOverride"/>.</summary>
public sealed class HttpAuditActor(IHttpContextAccessor accessor, ActorOverride background) : IAuditActor
{
    public int? UserId => int.TryParse(accessor.HttpContext?.User.FindFirst(AppClaims.UserId)?.Value, out var id) ? id : background.UserId;
    public string? IpAddress => accessor.HttpContext?.Connection.RemoteIpAddress?.ToString();
    public string? CorrelationId => accessor.HttpContext is { } http
        ? global::InternetCash.Api.Infrastructure.CorrelationId.Get(http)
        : background.CorrelationId;
}
