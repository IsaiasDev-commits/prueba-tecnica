# ---------- Build ----------
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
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
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
COPY --from=build /app .
USER $APP_UID
ENTRYPOINT ["dotnet", "InternetCash.Api.dll"]
