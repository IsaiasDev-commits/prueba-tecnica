# ADR 0010 — Despliegue con privilegios mínimos, respaldos y CI

- **Estado:** aceptada (fase 10)
- **Relacionadas:** ADR 0003 (sesiones), ADR 0004 (auditoría), ADR 0006 (cargas masivas)

## Contexto

Al cerrar la fase 9 el sistema se levantaba con `docker compose up`, pero solo en modo desarrollo:

- **Imágenes sin versión fija.** Había varias (`nginx:alpine`, `mssql/server:2022-latest`, `mailpit:latest`, `sdk:10.0`), así que una reconstrucción podía cambiar de herramientas sin que nada lo registrara.
- **Contenedores con privilegios innecesarios.** nginx corría como root y escuchaba en el puerto 80. Ni `api` ni `web` tenían comprobación de salud.
- **La API usaba `sa`.** Con ese login también aplicaba las migraciones al arrancar. La fase 4 dejó apuntado que el trigger de solo inserción de `auditlog` solo protege si el login de la aplicación no puede alterarlo.
- **Sin perfil de producción.** No había forma de exigir secretos ni de dejar de publicar SQL Server y Mailpit.
- **Base sin respaldos.** Estaba en recuperación `FULL` y nadie respaldaba el registro: en producción crecería sin límite. Tampoco había un procedimiento de restauración probado.
- **Tokens sin limpieza.** `refreshtoken` crecía con cada renovación de sesión.
- **Sin CI.** La suite completa solo se ejecutaba a mano, con `scripts/test-all.mjs`.

## Decisión

### 1. Imágenes y contenedores

- **Versiones exactas en todas las imágenes:**
  - SDK 10.0.405 y runtime 10.0.16;
  - Node 22.23.5 sobre Alpine 3.24;
  - nginx-unprivileged 1.31.7;
  - SQL Server 2022 CU28 GDR1, también en Testcontainers;
  - Mailpit 1.34.1.

  Dependabot propone las actualizaciones como pull requests.
- **`web`:** nginx-unprivileged (uid 101), escucha en 8080, `server_tokens off` y `/healthz`.
- **`api`:** usuario `app` (uid 1654) de la imagen oficial. Su `HEALTHCHECK` consulta `/health/live` a través de `/dev/tcp` de bash, porque la imagen no trae curl ni wget.
- **`api` y `web` en compose:**
  - `read_only: true`, con escritura solo en `/tmp` (tmpfs) y en sus volúmenes;
  - `cap_drop: [ALL]` y `no-new-privileges`.
- **SQL Server:** conserva su usuario `mssql` (uid 10001) y añade `no-new-privileges`.

### 2. Perfil de producción (`compose.prod.yml`)

**Secretos obligatorios.** Todos usan `${VAR:?}`: sin ellos, compose no arranca. La API también se niega a arrancar en Production con las credenciales públicas de desarrollo (fase 2).

**Tres logins y dos tareas únicas**, ejecutadas en orden:

| Paso | Login | Permisos | Qué hace |
|---|---|---|---|
| `dbinit` (sqlcmd) | `sa` | sysadmin | Crea la base, fija el modelo de recuperación y crea o rota los otros dos logins. Es idempotente |
| `migrate` (misma imagen de la API, `--migrate`) | migrador | `db_owner` de InternetCash | Migraciones, procedimientos almacenados, trigger y administrador inicial; después termina |
| `api` (`Database:MigrateOnStartup=false`) | aplicación | `db_datareader`, `db_datawriter`, `EXECUTE` sobre `dbo` | Atiende peticiones. No puede crear ni alterar objetos, ni desactivar el trigger de auditoría |

**Red.**

- Solo se publica el frontend, y por defecto en `127.0.0.1`.
- Delante va un proxy TLS en el mismo servidor. Es obligatorio porque la cookie de sesión es `Secure`.
- SQL Server y la API quedan en la red interna, y Mailpit no se levanta.
- La subred de Docker es fija y de confianza para `X-Forwarded-For`, con `ForwardLimit=2` (proxy TLS y nginx; ver el punto 3).

**Operación.** Reinicio `unless-stopped` y rotación de logs (10 MB × 5).

### 3. IP real del cliente detrás de dos proxies

`ForwardedHeaders:ForwardLimit` pasa a ser configurable (por defecto 1, como antes). Con el valor fijo en 1, la API habría tomado como cliente la IP del proxy TLS en todas las peticiones. Todos los usuarios compartirían así el límite de 10 inicios de sesión por minuto, y la sesión registraría la IP del proxy. La prueba de integración `Behind_a_tls_proxy_and_nginx_the_client_ip_is_two_hops_back` falló antes del cambio.

### 4. Respaldos y restauración

- **Modelo `FULL` explícito.** `dbinit` lo fija con `DB_RECOVERY_MODEL` porque el predeterminado depende de la edición.
- **`scripts/db/backup.sh full|diff|log`.** Usa `CHECKSUM` y `RESTORE VERIFYONLY`, copia el respaldo fuera del contenedor con su SHA-256 y aplica una retención local.
- **`scripts/db/restore.sh --yes`.** Comprueba los SHA-256, detiene la API, restaura en orden con `NORECOVERY`, vuelve a enlazar el usuario con su login (`APP_LOGIN`), ejecuta `DBCC CHECKDB` y vuelve a iniciar la API.
- **Frecuencias:** completo diario y registro cada 15 minutos (RPO de 15 minutos). La copia fuera del servidor es responsabilidad de la operación (`docs/DEPLOYMENT.md`).

### 5. Mantenimiento

`ExpiredTokenCleanupService` borra cada hora los tokens de refresco y de recuperación caducados hace más de un día. La detección de reutilización (ADR 0003) actúa mientras el token está vigente, así que no se pierde.

### 6. CI (GitHub Actions)

- **`ci.yml`:** los mismos niveles que el runner local, más `dotnet format`, `-warnaserror`, paquetes NuGet vulnerables y `npm audit`.
- **`codeql.yml`:** C# y TypeScript.
- **`dependency-review.yml`:** en cada pull request.
- **`dependabot.yml`:** actualizaciones semanales.

Todas las acciones están fijadas por SHA y los permisos por defecto son `contents: read`.

## Alternativas descartadas

- **Orquestar con Kubernetes o un PaaS.** Para un MVP de una sola sucursal, compose en un servidor cumple: reinicio automático, salud y volúmenes. El encargo pide no introducirlo sin necesidad demostrable.
- **Docker secrets o un gestor de secretos.** compose sin Swarm monta los secretos como archivos, y la API habría tenido que leerlos con `*_FILE`. El archivo `.env.prod`, con permisos 600 y fuera de Git, es el mínimo razonable para un servidor. Con un gestor externo (Vault o el del proveedor de nube), las mismas variables se inyectan sin cambiar el código.
- **Un solo login `db_owner` para la API.** Fue la primera versión de esta fase (`472fb98`). Se descartó porque la API podría desactivar el trigger de auditoría.
- **Migrar con `dotnet ef database update` desde el servidor.** Exige el SDK y el código fuente en producción. `--migrate` reutiliza la imagen ya construida.
- **Respaldos con SQL Server Agent.** Express no lo incluye. Los scripts se programan con cron del servidor y son los mismos en todas las ediciones.
- **TLS en el nginx del contenedor.** Obliga a montar certificados y a renovar con otra herramienta dentro del contenedor. Un proxy TLS en el servidor (Caddy o nginx con certbot) renueva solo y deja la imagen igual en todos los entornos.

## Consecuencias

- Hay que mantener tres secretos de base de datos y uno de JWT. Rotarlos consiste en cambiar `.env.prod` y repetir `up`: `dbinit` rota las contraseñas.
- El primer arranque es algo más lento, porque `dbinit` y `migrate` corren antes que la API.
- Sigue habiendo dos `HEALTHCHECK` distintos: el de la API depende de bash.
- Los workflows están validados con actionlint, pero aún no se han ejecutado en GitHub: hace falta un push autorizado.
- Las 18 vulnerabilidades del tooling de desarrollo del frontend quedan como riesgo aceptado hasta migrar a Angular 22 (`docs/SECURITY.md`).
