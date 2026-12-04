# InternetCash — Gestión de caja para un proveedor de internet

Prueba técnica **.NET 10 + Angular 21 + SQL Server**.

| Carpeta | Contenido |
|---------|-----------|
| `Backend/` | API REST .NET 10 (Onion Architecture), EF Core 10, migraciones, pruebas xUnit |
| `Backend/Database/StoredProcedures.sql` | Script de stored procedures y función usados |
| `Frontend/` | Angular 21 con NgModules, lazy loading y Bootstrap 5 |
| `Postman/` | Colección Postman (CRUD de cada tabla, registro de usuarios, login y procesos) + archivos de ejemplo para la carga masiva |
| `docker-compose.yml` | SQL Server + Mailpit + API + Web |
| `PLAN.md` | Matriz de requisitos, arquitectura, modelo de datos y avance |

## Ejecución con Docker (recomendado)

```bash
docker compose up -d --build
```

| Servicio | URL |
|----------|-----|
| Aplicación web | http://localhost:4200 |
| API / Swagger | http://localhost:5000/swagger (también http://localhost:4200/swagger) |
| Mailpit (correos de recuperación de contraseña) | http://localhost:8025 |
| SQL Server | `localhost,1433` · usuario `sa` |

Al arrancar, la API aplica las migraciones (tablas, datos de catálogo, menú por rol y **stored procedures**),
crea el administrador inicial y un catálogo inicial de servicios y cajas.

**Credenciales iniciales (solo desarrollo):** `admin2025` / `Admin2025`

### Credenciales predeterminadas: exclusivamente para desarrollo
Los valores por defecto de `docker-compose.yml`, `.env.example` y `appsettings.Development.json`
(contraseña `sa`, clave JWT y contraseña del administrador) son **públicos**. Por eso:

- `docker compose` arranca la API con `ASPNETCORE_ENVIRONMENT=Development` por defecto.
- Con cualquier otro entorno (p. ej. `Production`), la API **se niega a arrancar** si detecta alguna de esas
  credenciales (`DevelopmentCredentials`) e indica cuáles debe cambiar.
- Para otro entorno: copie `.env.example` a `.env`, defina `ASPNETCORE_ENVIRONMENT=Production` y valores propios
  para `SA_PASSWORD`, `JWT_KEY` (≥ 32 caracteres) y `ADMIN_PASSWORD`. Mailpit es solo un SMTP de pruebas: configure
  `Smtp__Host` / `Smtp__Port` de un servidor real.

### Flujo sugerido
1. **Administrador**: crea gestores y cajeros (Usuarios), cajas y servicios. Revisa el Dashboard.
2. **Gestor**: asigna cajeros a cajas (máx. 2) y genera turnos (`AC0001`, `PS0001`, ...). Los usuarios que registre quedan pendientes de aprobación del administrador.
3. **Cajero**: abre una caja (uso exclusivo), llama un turno, busca o registra al cliente por identificación y ejecuta: contratación, pago, cambio de servicio, cambio de forma de pago, cancelación o atención general. Finaliza el turno.

## Ejecución local sin Docker

- **Backend:** requiere el SDK de .NET 10 y un SQL Server en `localhost:1433`
  (`docker compose up -d sqlserver mailpit`). Luego ejecute `dotnet run --project Backend/src/InternetCash.Api`
  (usa `appsettings.Development.json`). Si no tiene el SDK instalado, `./dn.sh <comando dotnet>`
  ejecuta el SDK oficial en un contenedor; por ejemplo, `./dn.sh dotnet test InternetCash.sln`.
- **Frontend:** `cd Frontend && npm ci && npm start` → http://localhost:4200 (el proxy envía `/api` a `localhost:5000`).

## Pruebas

```bash
./dn.sh dotnet test InternetCash.sln          # Backend: 65 pruebas xUnit (reglas, servicios y regresión de auditoría)
cd Frontend && npx ng test --watch=false      # Frontend: 10 pruebas (validadores y guards)
npx newman run Postman/InternetCash.postman_collection.json --working-dir Postman   # API real: 141 peticiones / 191 aserciones
node Backend/tests/concurrency/concurrency-check.mjs   # Concurrencia real contra API + SQL Server (14 verificaciones)
```

> En Windows, ejecute `ng test` desde una ruta con la unidad en mayúscula (`C:\...`): vitest falla con
> "failed to find the runner" si la ruta llega como `c:/...`.

Resultados de la última ejecución (2026-12-04, stack levantado con `docker compose up -d --build`):

| Suite | Resultado |
|-------|-----------|
| Backend xUnit | 65/65 OK |
| Frontend vitest + build de producción | 10/10 OK, build sin errores |
| Newman (colección Postman) | 141 peticiones, 191 aserciones, 0 fallos · cubre los 85 endpoints de Swagger |
| Concurrencia (`concurrency-check.mjs`) | 14/14 OK |
| Recorrido E2E de la UI en Chrome (admin, gestor, cajero, recuperación) | 23/23 pasos, 0 errores de consola (3 corridas)¹ |
| Swagger a través de nginx (`:4200/swagger`) | index, CSS, JS y `swagger.json` → 200 |

¹ El recorrido E2E se ejecutó con un script Playwright local que no forma parte del repositorio.

## CRUD por tabla (requisito del PDF)

| Tabla | Crear | Leer | Actualizar | Eliminar (lógico) | Endpoints |
|-------|:-----:|:----:|:----------:|:-----------------:|-----------|
| `user` | ✔ | ✔ | ✔ (+ estado, aprobar/rechazar) | ✔ | `/api/users` (+ `/bulk`, `/pending`) |
| `client` | ✔ | ✔ | ✔ (+ estado) | ✔ | `/api/clients` (+ `/by-identification`, `/bulk`) |
| `cash` | ✔ | ✔ | ✔ | ✔ | `/api/cashes` (+ `/open`, `/close`, `/mine`, `/session`) |
| `usercash` | ✔ | ✔ | — ¹ | ✔ | `/api/cashes/{id}/users` |
| `turn` | ✔ | ✔ | ✔ (reasignar caja; llamar/finalizar/anular) | ✔ | `/api/turns` |
| `service` | ✔ | ✔ | ✔ | ✔ | `/api/services` |
| `device` | ✔ | ✔ | ✔ | ✔ | `/api/services/{id}/devices` |
| `contract` | ✔ | ✔ | ✔ (cambio de servicio / forma de pago / cancelación) | ✔ | `/api/contracts` |
| `payments` | ✔ | ✔ | — ² | ✔ (anulación) | `/api/payments` |
| `attention` | ✔ | ✔ | — ³ | ✔ | `/api/attentions` |
| `methodpayment` | ✔ | ✔ | ✔ | ✔ | `/api/method-payments` |
| `attentiontype` | ✔ | ✔ | ✔ | ✔ | `/api/attention-types` |
| `rol`, `userstatus`, `attentionstatus`, `statuscontract` | — ⁴ | ✔ | — ⁴ | — ⁴ | `/api/catalogs/*` |

Excepciones justificadas:
1. `usercash` es una relación con PK compuesta y sin atributos editables: se asigna o se quita.
2. Un pago es un registro financiero: no se edita; un pago erróneo se anula (eliminación lógica) y se registra de nuevo.
3. Una atención es la bitácora de lo realizado en un turno: no se edita para conservar la trazabilidad.
4. Roles y estados son códigos fijos que dirigen la lógica (autorización, menú, transiciones); modificarlos rompería
   reglas de negocio, por eso son de solo lectura y se cargan con las migraciones.

Las tablas `usersession`, `passwordreset`, `cashsession`, `menu` y `rolmenu` no están en el esquema del PDF; son
internas (sesiones, recuperación, exclusividad de caja y menú) y se gestionan mediante los flujos correspondientes.

## Arquitectura (Onion)

```
InternetCash.Api            → Controllers, JWT, Swagger, middleware de errores
InternetCash.Infrastructure → EF Core (SQL Server), migraciones, SP, BCrypt, SMTP, Excel/CSV
InternetCash.Application    → Casos de uso, DTOs, interfaces
InternetCash.Domain         → Entidades, reglas de validación, constantes, excepciones
```

### Decisiones relevantes
- **Concurrencia de cajas:** máximo 2 cajeros por caja (`sp_assign_user_cash` con `UPDLOCK/HOLDLOCK`) y **una sola sesión abierta por caja**, garantizada por un índice único filtrado (`cashsession`) y por `sp_open_cash_session`.
- **Exclusividad transaccional de las operaciones de caja:** cada operación (llamar/finalizar/anular turno, contratar, pagar, cambios, cancelación, atención, cola) abre una transacción y ejecuta `UPDATE cashsession ... WHERE enddate IS NULL`, que verifica y bloquea la sesión de caja en una sola sentencia hasta el commit. Las operaciones concurrentes del cajero se serializan; un logout, cierre de caja o desactivación concurrente espera a que la operación termine, y las posteriores reciben 409.
- **Sin turnos abandonados:** al hacer logout, al iniciar una nueva sesión, al desactivar/eliminar al usuario, al cambiar su rol o contraseña y cuando su sesión de caja queda abandonada (> 30 min sin actividad y otro cajero abre la caja), sus turnos en atención (`EAT`) vuelven a la cola (`PEN`).
- **Invalidación de sesiones:** cambiar el rol o la contraseña de un usuario (o desactivarlo) cierra sus sesiones; los JWT emitidos dejan de ser válidos en la siguiente petición.
- **Integridad transaccional:** cambio de servicio en `sp_change_contract_service` (`SUS` + nuevo contrato `REN` con la misma fecha fin) dentro de la misma transacción que registra la atención. Concurrencia optimista (`rowversion`) en turnos y contratos.
- **Turnos:** `sp_create_turn` genera el código `XX0000` por tipo de atención y día, sin duplicados en concurrencia.
- **Seguridad:** JWT con validación de sesión activa en cada petición (logout real), BCrypt, bloqueo tras 3 intentos fallidos y recuperación de contraseña con token de un solo uso (hash SHA-256, 30 min) enviado por SMTP. El token se consume de forma atómica (`UPDATE ... WHERE usedat IS NULL` mediante token de concurrencia): ante peticiones simultáneas solo una cambia la contraseña.
- **Script SQL:** `Backend/Database/StoredProcedures.sql` fija `QUOTED_IDENTIFIER` / `ANSI_NULLS` en ON (requerido por los índices filtrados), por lo que puede ejecutarse manualmente con `sqlcmd` sin opciones adicionales.
- **Eliminaciones lógicas** (`isdeleted` + filtros globales de EF Core).
- **Menú dinámico** desde las tablas `menu` / `rolmenu` según el rol.
