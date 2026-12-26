# Imágenes con versión fija: una reconstrucción no cambia de SDK ni de runtime sin un commit que lo diga.
# ---------- Build ----------
FROM mcr.microsoft.com/dotnet/sdk:11.0.101 AS build
WORKDIR /src
COPY Directory.Build.props InternetCash.sln ./
COPY src/InternetCash.Domain/InternetCash.Domain.csproj src/InternetCash.Domain/
COPY src/InternetCash.Application/InternetCash.Application.csproj src/InternetCash.Application/
COPY src/InternetCash.Infrastructure/InternetCash.Infrastructure.csproj src/InternetCash.Infrastructure/
COPY src/InternetCash.Api/InternetCash.Api.csproj src/InternetCash.Api/
RUN dotnet restore src/InternetCash.Api/InternetCash.Api.csproj
COPY Database/ Database/
COPY src/ src/
RUN dotnet publish src/InternetCash.Api/InternetCash.Api.csproj -c Release -o /app --no-restore

# ---------- Runtime ----------
# Versión fijada: 10.0.16 corrige CVE-2026-128145 (GHSA-jhxf-6qff-p2jg) en el runtime.
FROM mcr.microsoft.com/dotnet/aspnet:10.0.16
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
COPY --from=build /app .
# Archivos de importación pendientes (volumen): el directorio pertenece al usuario sin privilegios.
RUN mkdir -p /app/imports && chown $APP_UID /app/imports
USER $APP_UID
# Vivacidad sin dependencias (/health/live). La imagen no trae curl ni wget: bash abre el socket TCP.
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8080 && printf 'GET /health/live HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&3 && head -n1 <&3 | grep -q ' 200 '"]
ENTRYPOINT ["dotnet", "InternetCash.Api.dll"]
