#!/usr/bin/env bash
# Restauración de InternetCash a partir de un respaldo completo y, opcionalmente, un diferencial y los respaldos del
# registro posteriores, en orden (estrategia en docs/DEPLOYMENT.md). DESTRUCTIVO: reemplaza la base actual.
#
#   SA_PASSWORD=... scripts/db/restore.sh --yes backups/InternetCash_full_X.bak [backups/..._diff_Y.dif] [backups/..._log_Z.trn ...]
#
# Variables: SQL_CONTAINER (internetcash-sqlserver-1), API_CONTAINER (internetcash-api-1: se detiene durante la
#            restauración y se vuelve a iniciar), DB_NAME (InternetCash), APP_LOGIN (si se indica, vuelve a enlazar el
#            usuario de la base con ese login: necesario al restaurar en otro servidor, donde el SID del login cambia).
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash en Windows: no convertir las rutas del contenedor
# ...pero sí las del equipo en docker cp (en Linux/macOS no hay cygpath y la ruta queda igual).
host_path() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }

if [ "${1:-}" != "--yes" ]; then
  echo "La restauración reemplaza la base actual. Repita el comando con --yes como primer argumento para confirmar." >&2
  exit 2
fi
shift
[ $# -ge 1 ] || { echo "Indique al menos el respaldo completo (.bak)." >&2; exit 2; }

CONTAINER=${SQL_CONTAINER:-internetcash-sqlserver-1}
API=${API_CONTAINER:-internetcash-api-1}
DB=${DB_NAME:-InternetCash}
: "${SA_PASSWORD:?Defina SA_PASSWORD (contraseña de sa del contenedor de SQL Server)}"

sqlcmd() {
  docker exec -e SQLCMDPASSWORD="$SA_PASSWORD" "$CONTAINER" /opt/mssql-tools18/bin/sqlcmd -C -b -S localhost -U sa -h -1 -W "$@"
}

# 1. Integridad de los archivos (SHA-256 generado por backup.sh) y copia al contenedor.
docker exec "$CONTAINER" mkdir -p /var/opt/mssql/backup/restore
inner=()
for f in "$@"; do
  [ -f "$f" ] || { echo "No existe: $f" >&2; exit 2; }
  if [ -f "$f.sha256" ]; then (cd "$(dirname "$f")" && sha256sum -c --quiet "$(basename "$f").sha256") || { echo "SHA-256 no coincide: $f" >&2; exit 4; }; fi
  docker cp "$(host_path "$f")" "$CONTAINER:/var/opt/mssql/backup/restore/$(basename "$f")" >/dev/null
  p="/var/opt/mssql/backup/restore/$(basename "$f")"
  sqlcmd -Q "RESTORE VERIFYONLY FROM DISK = N'$p' WITH CHECKSUM" >/dev/null
  inner+=("$p")
done

# 2. Sin conexiones de la aplicación durante la restauración.
api_was_running=false
if docker inspect -f '{{.State.Running}}' "$API" 2>/dev/null | grep -q true; then
  api_was_running=true
  docker stop "$API" >/dev/null
fi
restart_api() { if $api_was_running; then docker start "$API" >/dev/null; echo "API iniciada de nuevo ($API)."; fi; }
trap restart_api EXIT

sqlcmd -Q "IF DB_ID(N'$DB') IS NOT NULL ALTER DATABASE [$DB] SET SINGLE_USER WITH ROLLBACK IMMEDIATE" >/dev/null

# 3. Completo y diferencial/registro en orden; todos con NORECOVERY salvo el último.
last=$(( ${#inner[@]} - 1 ))
for i in "${!inner[@]}"; do
  p=${inner[$i]}
  mode=NORECOVERY; [ "$i" -eq "$last" ] && mode=RECOVERY
  case "$p" in
    *.trn) sqlcmd -Q "RESTORE LOG [$DB] FROM DISK = N'$p' WITH $mode" >/dev/null ;;
    *.dif) sqlcmd -Q "RESTORE DATABASE [$DB] FROM DISK = N'$p' WITH $mode" >/dev/null ;;
    *)     sqlcmd -Q "RESTORE DATABASE [$DB] FROM DISK = N'$p' WITH REPLACE, $mode" >/dev/null ;;
  esac
  echo "OK restaurado $(basename "$p") ($mode)"
done
sqlcmd -Q "ALTER DATABASE [$DB] SET MULTI_USER" >/dev/null

# 4. Login de la aplicación (otro servidor = otro SID) e integridad lógica.
if [ -n "${APP_LOGIN:-}" ]; then
  sqlcmd -Q "IF SUSER_ID(N'$APP_LOGIN') IS NOT NULL AND EXISTS (SELECT 1 FROM [$DB].sys.database_principals WHERE name = N'$APP_LOGIN') EXEC (N'USE [$DB]; ALTER USER [$APP_LOGIN] WITH LOGIN = [$APP_LOGIN]')" >/dev/null
  echo "Usuario $APP_LOGIN enlazado con su login."
fi
sqlcmd -Q "DBCC CHECKDB (N'$DB') WITH NO_INFOMSGS" >/dev/null
echo "OK DBCC CHECKDB sin errores"
docker exec "$CONTAINER" rm -rf /var/opt/mssql/backup/restore
