# Despliegue

Esta guía explica cómo desplegar InternetCash 2.0 en un servidor propio con Docker Compose, cómo actualizarlo, cómo
respaldar y restaurar SQL Server, y qué vigilar. Las decisiones están en
[ADR 0010](adr/0010-deployment-least-privilege-and-recovery.md).

> El proyecto no se ha desplegado en ninguna infraestructura externa. El perfil de producción se verificó en local,
> con secretos aleatorios y la edición Express (`docs/evidence/phase10/prod-profile-test.txt`). La parte del proxy
> TLS con certificado público es un procedimiento documentado, no probado.

## Arquitectura del despliegue

```mermaid
flowchart LR
    U[Navegador] -- HTTPS 443 --> P["Proxy TLS del host<br/>(Caddy, nginx, Traefik…)"]
    P -- "HTTP 127.0.0.1:8080" --> W
    subgraph D["Red Docker (DOCKER_SUBNET)"]
        W["web<br/>nginx sin privilegios<br/>SPA + proxy /api"] -- "HTTP :8080" --> A["api<br/>ASP.NET Core 10<br/>login sin DDL"]
        A -- "TDS :1433" --> S[("sqlserver<br/>SQL Server 2022")]
        I["dbinit (tarea)<br/>crea base y logins"] -.-> S
        M["migrate (tarea)<br/>--migrate, login migrador"] -.-> S
    end
    A -- "SMTP 587" --> E[Servidor de correo]
    S --- V1[(volumen sqldata)]
    A --- V2[(volumen importdata)]
    B["scripts/db/backup.sh (cron)"] -. "docker exec / docker cp" .-> S
    B --> O[Copia fuera del servidor]
```

En cada `up`, el orden de arranque es:

1. `sqlserver` hasta que pasa su comprobación de salud.
2. `dbinit` crea o actualiza la base y los logins, y termina.
3. `migrate` aplica las migraciones y crea el administrador inicial, y termina.
4. `api` y `web` arrancan.

Si `dbinit` o `migrate` fallan, la API no arranca.

| Archivo | Para qué |
|---|---|
| `docker-compose.yml` | Base común: servicios, imágenes fijadas, comprobaciones de salud, endurecimiento. Solo, levanta el entorno de desarrollo |
| `compose.prod.yml` | Superposición de producción: secretos obligatorios, logins separados, sin puertos internos publicados, sin Mailpit, reinicio automático y rotación de logs |
| `.env.prod.example` | Plantilla de variables. Se copia a `.env.prod`, que no se versiona |
| `scripts/db/create-app-login.sql` | Lo ejecuta `dbinit`. Es idempotente: crea la base, fija el modelo de recuperación y crea o rota los dos logins |
| `scripts/db/backup.sh`, `scripts/db/restore.sh` | Respaldo y restauración |

## Requisitos del servidor

- **Sistema:** Linux x86-64 (la imagen de SQL Server para Linux no se publica para ARM), con 2 vCPU y 4 GB de RAM
  como mínimo (SQL Server necesita 2 GB). Disco para la base, sus respaldos locales y los archivos de carga (hasta
  50 MB cada uno, se borran al terminar).
- **Docker:** Docker Engine 24 o posterior y Docker Compose v2.24.4 o posterior (`compose.prod.yml` usa `!reset` y
  `!override`). Se verificó con Compose v2.40.
- **Red:** un nombre DNS que apunte al servidor y los puertos 80 y 443 abiertos para el proxy TLS. No abra 1433, 8080
  ni ningún otro puerto.
- **Correo:** un servidor SMTP real para las invitaciones y la recuperación de contraseña.
- **Licencia de SQL Server:** `MSSQL_PID=Express` es gratuita (10 GB por base de datos). Para más volumen, Standard o
  Enterprise con su licencia. Developer no se puede usar en producción.

## Primer despliegue

```bash
git clone <repositorio> /opt/internetcash && cd /opt/internetcash
git checkout <etiqueta-de-versión>

cp .env.prod.example .env.prod
chmod 600 .env.prod
# Complete TODOS los valores. Para cada secreto:
openssl rand -base64 48 | tr -d "'\n"; echo
```

Notas sobre `.env.prod`:

- `SA_PASSWORD` debe cumplir la política de SQL Server: 8 caracteres o más, con mayúsculas, minúsculas, números y
  símbolos.
- Las contraseñas de los logins no pueden llevar comillas simples.
- `JWT_KEY` debe tener al menos 32 caracteres.
- `FRONTEND_URL` es la URL pública con `https://`. Se usa en los enlaces de los correos y como origen permitido de
  CORS.
- Si falta una variable obligatoria, `docker compose` se niega a arrancar e indica cuál.

```bash
export COMPOSE_PROJECT_NAME=internetcash
alias dc='docker compose --env-file .env.prod -f docker-compose.yml -f compose.prod.yml'

IMAGE_TAG=2.0.0 dc build
IMAGE_TAG=2.0.0 dc up -d
dc ps                      # sqlserver, api y web "healthy"; dbinit y migrate "exited (0)"
dc logs migrate            # "Migraciones aplicadas (--migrate): la API no se inicia."
curl -fsS http://127.0.0.1:8080/healthz
```

Entre en `https://<su-dominio>` con `ADMIN_USERNAME` y `ADMIN_PASSWORD` y **cambie la contraseña** del administrador.
La de `.env.prod` solo se usa para crearlo la primera vez.

## TLS

nginx (`web`) sirve HTTP en `127.0.0.1:${WEB_PORT}`. Delante debe haber un proxy TLS: la cookie de sesión es
`Secure` y el navegador no la envía por HTTP fuera de `localhost`.

Ejemplo con Caddy en el mismo servidor, que obtiene y renueva el certificado solo:

```caddyfile
internetcash.example.com {
    encode gzip
    header Strict-Transport-Security "max-age=31536000; includeSubDomains"
    reverse_proxy 127.0.0.1:8080
}
```

Con nginx, Apache o Traefik, la configuración equivale a `proxy_pass http://127.0.0.1:8080` con
`X-Forwarded-For` y `X-Forwarded-Proto`.

El ejemplo no activa el log de accesos de Caddy. Si el proxy registra accesos, no debe guardar la query de las rutas
`/auth/` ni del `Referer`: los enlaces de recuperación e invitación enviados antes de la versión con `#token=` llevan
el token en la query y siguen siendo válidos hasta 72 horas. El nginx de la imagen ya la omite (`log_format auth_safe`).

**IP real del cliente.** El límite de inicios de sesión es por IP, así que la API tiene que ver la del cliente y no la
del proxy. La cadena es proxy TLS → nginx → API, y `compose.prod.yml` la configura así:

- `ForwardLimit=2`: dos saltos de proxy.
- Confía en la subred de Docker (`DOCKER_SUBNET`), por la que nginx ve al proxy del host, y en `TLS_PROXY_IP`.

Si el proxy TLS está en otra máquina, ponga su IP en `TLS_PROXY_IP`. Si se configura mal, todos los usuarios
comparten la IP del proxy y el límite de 10 inicios de sesión por minuto se aplica a todos a la vez. La API solo
acepta `X-Forwarded-For` de esas redes, así que un cliente no puede falsificarla (`RateLimitingTests`).

**Conexión de la API con SQL Server.** `compose.prod.yml` usa `Encrypt=True;TrustServerCertificate=True`: el tráfico
va cifrado, pero la API no valida el certificado, que SQL Server genera autofirmado al arrancar. Es aceptable porque
SQL Server no publica ningún puerto y el tráfico no sale de la red Docker del propio servidor: quien pudiera
interceptarlo ya controlaría el host. **Si SQL Server pasa a otra máquina o a un servicio gestionado**, la cadena de
conexión de `api` y `migrate` debe llevar `TrustServerCertificate=False`, el nombre del servidor que figura en su
certificado (no `sqlserver`) y un certificado emitido por una CA en la que confíe la imagen de la API.

## Actualización

```bash
cd /opt/internetcash
SA_PASSWORD=... scripts/db/backup.sh full          # respaldo antes de migrar (ver más abajo)
git fetch --tags && git checkout <nueva-etiqueta>
IMAGE_TAG=2.1.0 dc build
IMAGE_TAG=2.1.0 dc up -d                           # migrate se ejecuta antes que la nueva API
dc ps && dc logs --tail 50 api
```

Durante la actualización hay unos segundos sin servicio, mientras se recrea la API. El MVP corre en una sola
instancia y no tiene despliegue sin corte.

**Vuelta atrás:**

- Si la versión nueva **no** trae migraciones, basta con volver a la etiqueta anterior:
  `git checkout <anterior> && IMAGE_TAG=2.0.0 dc up -d --build`. La imagen de la API anterior sigue en el servidor
  con su etiqueta.
- Si **trae** migraciones, restaure el respaldo previo a la actualización (sección siguiente) y después vuelva a la
  etiqueta anterior. No se usan migraciones `Down`: no se prueban y pueden perder datos. Los datos creados después
  del respaldo se pierden, salvo que se restaure con los respaldos del registro.

## Respaldos y restauración

### Estrategia

| Respaldo | Frecuencia | Comando | Notas |
|---|---|---|---|
| Completo | Diario (02:00) | `scripts/db/backup.sh full` | Base de cada cadena de restauración |
| Registro de transacciones | Cada 15 min | `scripts/db/backup.sh log` | Requiere recuperación `FULL` (`DB_RECOVERY_MODEL`). Pérdida máxima (RPO): unos 15 min. Además impide que el registro crezca sin límite |
| Diferencial | Opcional, cada 6 h | `scripts/db/backup.sh diff` | Acorta la restauración en bases grandes |
| Copia fuera del servidor | Tras cada respaldo | `rclone`, `rsync`, almacenamiento de objetos… | Un respaldo en la misma máquina no protege de perderla |
| Prueba de restauración | Mensual | `scripts/db/restore.sh` en un servidor de prueba | Un respaldo que no se ha restaurado no está probado |

Cada respaldo:

- se crea con `CHECKSUM` y se comprueba con `RESTORE VERIFYONLY`;
- se copia fuera del contenedor con un archivo `.sha256`, y se borra del volumen de SQL Server;
- se conserva en local durante `KEEP_DAYS` (14 por defecto).

Si la base está en `SIMPLE`, `backup.sh log` se niega a ejecutarse (código de salida 3).

### Programación (cron)

```bash
# /etc/internetcash/backup.env (root, chmod 600)
SA_PASSWORD=...
SQL_CONTAINER=internetcash-sqlserver-1
BACKUP_DIR=/var/backups/internetcash
KEEP_DAYS=14
```

```cron
# crontab -e (root)
0 2 * * *     cd /opt/internetcash && set -a && . /etc/internetcash/backup.env && scripts/db/backup.sh full && rclone copy /var/backups/internetcash remoto:internetcash >> /var/log/internetcash-backup.log 2>&1
*/15 * * * *  cd /opt/internetcash && set -a && . /etc/internetcash/backup.env && scripts/db/backup.sh log  && rclone copy /var/backups/internetcash remoto:internetcash >> /var/log/internetcash-backup.log 2>&1
```

Los scripts no reciben la contraseña de `sa` en la línea de comandos: la pasan a `sqlcmd` con `SQLCMDPASSWORD`.
Vigile el log de cron. Un respaldo que falla termina con un código distinto de 0 y no borra los anteriores.

### Restauración

La restauración **reemplaza** la base actual y pide `--yes` como primer argumento. Los archivos se indican en orden:
el completo, el diferencial si lo hay y los del registro posteriores.

```bash
set -a && . /etc/internetcash/backup.env
scripts/db/restore.sh --yes \
  backups/InternetCash_full_20261225T020000Z.bak \
  backups/InternetCash_log_20261225T021500Z.trn \
  backups/InternetCash_log_20261225T023000Z.trn
```

El script hace lo siguiente:

1. Comprueba el SHA-256 de cada archivo. Si alguno no coincide, se detiene sin tocar la base (código 4).
2. Ejecuta `RESTORE VERIFYONLY`.
3. Detiene la API (`API_CONTAINER`) y pone la base en `SINGLE_USER`.
4. Restaura con `NORECOVERY` hasta el último archivo, que se restaura con `RECOVERY`.
5. Vuelve a `MULTI_USER` y ejecuta `DBCC CHECKDB`.
6. Arranca la API otra vez, también si algo falla.

La base queda en el estado del último respaldo del registro aplicado. El script no restaura a un instante arbitrario
dentro de un respaldo del registro (`STOPAT`): esa granularidad la da la frecuencia de 15 min.

**En otro servidor** (por ejemplo, tras perder el original):

1. Despliegue como en «Primer despliegue» con el mismo `.env.prod`.
2. Restaure.
3. Pase `APP_LOGIN=internetcash_app`: el script vuelve a enlazar el usuario de la base con el login del servidor
   nuevo, cuyo SID es distinto.
4. Ejecute `dc up -d` para que `dbinit` vuelva a aplicar los permisos.

**Prueba realizada (2026-12-25)** sobre el stack de pruebas
([`backup-restore-test.txt`](evidence/phase10/backup-restore-test.txt)):

- Se respaldó la base completa, se creó un registro A, se respaldó el registro de transacciones y se creó un
  registro B.
- Al restaurar, A existe y B no. La restauración tardó 11 s y `CHECKDB` terminó sin errores.
- Un respaldo con un byte alterado se rechazó.
- El respaldo del registro se negó a ejecutarse con la base en `SIMPLE`.

El tiempo de restauración (RTO) depende del tamaño de la base. Mídalo en la prueba mensual.

**Archivos de carga.** El volumen `importdata` solo guarda archivos de cargas en curso, que se borran al terminar.
No hace falta respaldarlo: tras una restauración, las cargas que estaban en curso se pueden volver a subir.

## Salud y monitorización

| Comprobación | Cómo | Qué indica |
|---|---|---|
| Estado de los contenedores | `dc ps` (columna STATUS) | Las imágenes tienen `HEALTHCHECK`: API en `/health/live`, nginx en `/healthz`, SQL Server con `sqlcmd SELECT 1` |
| Frontend | `curl -fsS http://127.0.0.1:8080/healthz` | nginx responde |
| API con base de datos | `dc exec api bash -c 'exec 3<>/dev/tcp/127.0.0.1/8080; printf "GET /health/ready HTTP/1.0\r\n\r\n" >&3; head -n1 <&3'` | `200` si SQL Server responde; `503` si no |
| Logs | `dc logs -f api` | JSON en una línea por evento, con `CorrelationId`. Cada error 500 lleva el mismo id que recibió el cliente |
| Respaldos | `/var/log/internetcash-backup.log` y la fecha del último `.trn` en `BACKUP_DIR` | Un respaldo del registro de hace más de 30 min es una alerta |

Para alertar, cualquier monitor externo (Uptime Kuma, el de su proveedor…) puede comprobar
`https://<dominio>/healthz`, y `docker events` o un agente de logs pueden vigilar los contenedores que pasan a
`unhealthy`. Los logs rotan (10 MB × 5 por contenedor). Para conservarlos más tiempo, envíelos a un sistema
centralizado.

## Rotación de secretos

| Secreto | Cómo rotarlo | Efecto |
|---|---|---|
| `DB_PASSWORD`, `DB_MIGRATOR_PASSWORD` | Cambie el valor en `.env.prod` y ejecute `dc up -d` | `dbinit` hace `ALTER LOGIN … WITH PASSWORD` y la API se recrea con la nueva cadena de conexión. Unos segundos sin servicio |
| `JWT_KEY` | Cambie el valor y ejecute `dc up -d` | Los tokens de acceso emitidos dejan de valer. El navegador obtiene uno nuevo con su sesión (el token de refresco no depende de la clave) |
| `SA_PASSWORD` | `MSSQL_SA_PASSWORD` solo se aplica al crear el volumen. Cambie la contraseña con `ALTER LOGIN sa WITH PASSWORD = '…'` mediante `sqlcmd` dentro del contenedor, actualice `.env.prod` y `backup.env`, y ejecute `dc up -d`: la comprobación de salud de SQL Server usa esa variable | Ninguno para la aplicación |
| `ADMIN_PASSWORD` | Desde la aplicación (perfil, o «¿Olvidó su contraseña?») | El valor de `.env.prod` solo se usa la primera vez |
| `SMTP_PASSWORD` | Cambie el valor y ejecute `dc up -d` | — |

Para cerrar las sesiones de un usuario (por ejemplo, ante una sospecha de robo), desactívelo y reactívelo desde la
administración, o cambie su contraseña. Cualquiera de las dos acciones cierra sus sesiones en la siguiente petición.

## Desarrollo local

```bash
docker compose up -d --build      # SQL Server, Mailpit, API (Development) y web
```

| Servicio | URL |
|---|---|
| Aplicación | http://localhost:4200 |
| API y Swagger (solo Development) | http://localhost:5000/swagger, también http://localhost:4200/swagger |
| Mailpit | http://localhost:8025 |
| SQL Server | `localhost,1433`, usuario `sa` |

Las credenciales por defecto (`admin2025` / `Admin2025`, la contraseña de `sa` y la clave JWT) son públicas. La API se
niega a arrancar con ellas fuera de Development (`DevelopmentCredentials`).

## Problemas frecuentes

| Síntoma | Causa probable | Solución |
|---|---|---|
| `compose` termina con `Defina X` | Falta una variable obligatoria en `.env.prod` | Complétela |
| `dbinit` sale con un código distinto de 0 | Contraseña que no cumple la política de SQL Server, o el mismo nombre para los dos logins (el script lo rechaza) | `dc logs dbinit` |
| `migrate` sale con un código distinto de 0 | La base no es accesible o una migración falla | `dc logs migrate`. La API no arranca hasta que `migrate` termina bien |
| La API se niega a arrancar en Production | Se dejó una credencial de desarrollo (`DevelopmentCredentials`) | El mensaje indica cuál cambiar |
| Inicio de sesión correcto, pero se pierde la sesión al recargar | Sin HTTPS: el navegador descarta la cookie `Secure` | Configure el proxy TLS |
| 429 para todos los usuarios a la vez | La API ve la IP del proxy (`ForwardedHeaders` mal configurado) | Revise `DOCKER_SUBNET`, `TLS_PROXY_IP` y que el proxy envíe `X-Forwarded-For` |
| No llegan los correos | SMTP mal configurado | `dc logs api`: los envíos fallidos se registran con el asunto y el error SMTP, sin la dirección, y se reintentan |
| `/swagger` responde 404 | Comportamiento esperado: Swagger solo existe en Development | — |
| `backup.sh log` sale con código 3 | Recuperación `SIMPLE` | Use `DB_RECOVERY_MODEL=FULL` y `dc up -d`, o solo respaldos completos y diferenciales |

## Limitaciones

- **Una sola instancia de la API.** Los límites de peticiones, las colas de correo y de recuperación y la clave de
  Data Protection (no se usa para datos persistentes) están en memoria. Para escalar en horizontal habría que
  compartir esos estados. Con el volumen de una red de cajas no hace falta.
- **Actualización con corte** de unos segundos.
- **SQL Server en el mismo servidor** que la aplicación. En una instalación mayor, una instancia gestionada o
  dedicada mejora la disponibilidad. Basta con cambiar las cadenas de conexión y no usar `dbinit`.
- **Sin registro de imágenes.** Las imágenes se construyen en el servidor desde una etiqueta de git. Publicarlas en
  un registro (con firma) es el siguiente paso natural, pero no se ha hecho porque requiere infraestructura externa.
- **CI configurado, no ejecutado en GitHub**: ver [`TESTING.md`](TESTING.md#integración-continua).
