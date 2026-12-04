#!/usr/bin/env bash
# Ejecuta el SDK de .NET 10 en contenedor sobre la carpeta Backend
MSYS_NO_PATHCONV=1 docker run --rm -v "$(cd "$(dirname "$0")" && pwd -W)/Backend:/src" -v nuget-cache:/root/.nuget/packages -w /src mcr.microsoft.com/dotnet/sdk:10.0 "$@"
