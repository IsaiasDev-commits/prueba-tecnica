using System.Net;
using Microsoft.AspNetCore.HttpOverrides;

namespace InternetCash.Api.Infrastructure;

/// <summary>
/// IP real del cliente detrás del proxy inverso. Solo se aceptan cabeceras <c>X-Forwarded-*</c> de los
/// proxies o redes configurados en <c>ForwardedHeaders:KnownProxies</c> / <c>KnownNetworks</c>; sin configuración no se
/// procesa ninguna (un cliente directo no puede falsear su IP). Por defecto se toma un solo salto: nginx añade la IP que ve
/// al final de <c>X-Forwarded-For</c>, por lo que lo que el cliente haya escrito antes se ignora.
/// <para>
/// <c>ForwardLimit</c> = 2 cuando hay un proxy TLS delante de nginx (producción): nginx ve al proxy TLS y el proxy TLS al
/// cliente. Las IP de ambos proxies deben estar en <c>KnownProxies</c>/<c>KnownNetworks</c>; el recorrido se detiene en
/// la primera IP que no es de confianza, así que un valor mayor no permite falsear la IP desde fuera.
/// </para>
/// </summary>
public static class ForwardedHeadersSetup
{
    public const string Section = "ForwardedHeaders";

    public static IServiceCollection AddTrustedForwardedHeaders(this IServiceCollection services, IConfiguration configuration)
    {
        var section = configuration.GetSection(Section);
        var proxies = section.GetSection("KnownProxies").Get<string[]>() ?? [];
        var networks = section.GetSection("KnownNetworks").Get<string[]>() ?? [];
        var forwardLimit = section.GetValue<int?>("ForwardLimit") ?? 1;
        if (forwardLimit is < 1 or > 5)
            throw new InvalidOperationException($"{Section}:ForwardLimit debe estar entre 1 y 5 (valor: {forwardLimit}).");

        return services.Configure<ForwardedHeadersOptions>(o =>
        {
            // Importante: con KnownProxies y KnownIPNetworks vacías el middleware confía en CUALQUIER origen.
            // Por eso, sin proxies configurados no se procesa ninguna cabecera (lo verifica RateLimitingTests).
            o.ForwardedHeaders = proxies.Length + networks.Length == 0
                ? ForwardedHeaders.None
                : ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            o.ForwardLimit = forwardLimit;
            o.KnownProxies.Clear();
            o.KnownIPNetworks.Clear();
            foreach (var proxy in proxies) o.KnownProxies.Add(IPAddress.Parse(proxy));
            foreach (var network in networks) o.KnownIPNetworks.Add(System.Net.IPNetwork.Parse(network));
        });
    }
}
