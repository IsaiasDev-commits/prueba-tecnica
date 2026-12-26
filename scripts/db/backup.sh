#!/usr/bin/env bash
# Respaldo de la base InternetCash desde el contenedor de SQL Server (estrategia en docs/DEPLOYMENT.md).
#
#   SA_PASSWORD=... scripts/db/backup.sh full    # completo (diario)
#   SA_PASSWORD=... scripts/db/backup.sh diff    # diferencial desde el último completo (opcional)
#   SA_PASSWORD=... scripts/db/backup.sh log     # registro de transacciones (cada 15 min; requiere recuperación FULL)
#
# Variables: SQL_CONTAINER (internetcash-sqlserver-1), DB_NAME (InternetCash), BACKUP_DIR (./backups),
#            KEEP_DAYS (14: borra del directorio local los respaldos más antiguos).
# Cada respaldo se verifica (CHECKSUM + RESTORE VERIFYONLY), se copia fuera del contenedor con su SHA-256 y se borra
# del volumen de SQL Server. Copie BACKUP_DIR a otro servidor o almacenamiento: un respaldo en la misma máquina no
# protege de perderla.
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash en Windows: no convertir las rutas del contenedor
# ...pero sí las del equipo en docker cp (en Linux/macOS no hay cygpath y la ruta queda igual).
host_path() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }

TYPE=${1:-full}
CONTAINER=${SQL_CONTAINER:-internetcash-sqlserver-1}
DB=${DB_NAME:-InternetCash}
OUT=${BACKUP_DIR:-./backups}
KEEP_DAYS=${KEEP_DAYS:-14}
: "${SA_PASSWORD:?Defina SA_PASSWORD (contraseña de sa del contenedor de SQL Server)}"

case "$TYPE" in
  full) ext=bak; what="DATABASE"; opts="" ;;
  diff) ext=dif; what="DATABASE"; opts="DIFFERENTIAL," ;;
  log)  ext=trn; what="LOG"; opts="" ;;
  *) echo "Tipo desconocido: $TYPE (use full, diff o log)" >&2; exit 2 ;;
esac

sqlcmd() {
  docker exec -e SQLCMDPASSWORD="$SA_PASSWORD" "$CONTAINER" /opt/mssql-tools18/bin/sqlcmd -C -b -S localhost -U sa -h -1 -W "$@"
}

if [ "$TYPE" = log ]; then
  model=$(sqlcmd -Q "SET NOCOUNT ON; SELECT recovery_model_desc FROM sys.databases WHERE name = N'$DB'" | tr -d '\r ')
  if [ "$model" != FULL ]; then
    echo "La base $DB está en recuperación $model: no admite respaldos del registro. Use full/diff o cambie a FULL (DB_RECOVERY_MODEL)." >&2
    exit 3
  fi
fi

stamp=$(date -u +%Y%m%dT%H%M%SZ)
name="${DB}_${TYPE}_${stamp}.${ext}"
inner="/var/opt/mssql/backup/$name"
mkdir -p "$OUT"
docker exec "$CONTAINER" mkdir -p /var/opt/mssql/backup

started=$(date +%s)
sqlcmd -Q "BACKUP $what [$DB] TO DISK = N'$inner' WITH $opts CHECKSUM, INIT, NAME = N'$DB $TYPE $stamp'" >/dev/null
sqlcmd -Q "RESTORE VERIFYONLY FROM DISK = N'$inner' WITH CHECKSUM" >/dev/null
docker cp "$CONTAINER:$inner" "$(host_path "$OUT/$name")" >/dev/null
docker exec "$CONTAINER" rm -f "$inner"
(cd "$OUT" && sha256sum "$name" > "$name.sha256")

size=$(wc -c < "$OUT/$name" | tr -d ' ')
echo "OK $TYPE → $OUT/$name ($size bytes, $(( $(date +%s) - started )) s, verificado)"

find "$OUT" -maxdepth 1 -type f -name "${DB}_*" -mtime +"$KEEP_DAYS" -print -delete | sed 's/^/Borrado por antigüedad: /'
