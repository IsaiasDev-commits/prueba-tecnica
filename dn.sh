#!/usr/bin/env bash
# Ejecuta el SDK de .NET 10 en contenedor sobre la carpeta Backend.
# El socket de Docker permite a las pruebas de integración levantar SQL Server con Testcontainers;
# los contenedores hermanos se alcanzan a través de host.docker.internal.
MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$(cd "$(dirname "$0")" && pwd -W)/Backend:/src" \
  -v nuget-cache:/root/.nuget/packages \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -e TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal \
  --add-host=host.docker.internal:host-gateway \
  -w /src mcr.microsoft.com/dotnet/sdk:10.0 "$@"
