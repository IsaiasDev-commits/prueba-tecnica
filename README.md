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
| `audit/` | Batería de auditoría de los 85 endpoints, recorrido E2E en Chrome (`audit/e2e/`), entornos aislados y evidencias |
| `FINAL_REPORT.md` | Resultados definitivos, matriz de cumplimiento del PDF, instalación, limitaciones y reproducción |
| `AUDIT_REPORT.md` | Auditoría de endpoints: inventario, escenarios esperado/obtenido, defectos y correcciones |

## Ejecución con Docker (recomendado)

Requisitos: Docker Desktop (o Docker Engine + Compose v2) y los puertos 4200, 5000, 8025, 1025 y 1433 libres.
No se necesita .NET ni Node.js en la máquina: las imágenes compilan el backend y el frontend.

```bash
docker compose up -d --build
```

La primera construcción descarga las imágenes base (SQL Server, .NET 10, Node 22, nginx); SQL Server tarda unos
segundos en estar listo y la API espera a que pase su healthcheck. Compruebe que todo está arriba con
`curl http://localhost:5000/health` (`Healthy`) y abra http://localhost:4200.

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

Las suites de API, concurrencia y E2E se ejecutan contra el stack real (sin mocks). Para no tocar los datos de
desarrollo, use un **entorno aislado** con base de datos propia (`audit/final.env`: web :4700, API :5500, Mailpit :8030):

```bash
docker compose -p icash-final --env-file audit/final.env up -d --build      # instalación limpia aislada

./dn.sh dotnet test InternetCash.sln          # Backend: 75 pruebas xUnit (reglas, servicios y regresiones de auditoría)
cd Frontend && npx ng test --watch=false      # Frontend: 14 pruebas vitest (validadores, guards y fechas UTC)
cd Frontend && npx ng build --configuration production
npx newman run Postman/InternetCash.postman_collection.json --working-dir Postman \
    --env-var baseUrl=http://localhost:5500 --env-var mailpitUrl=http://localhost:8030   # 177 peticiones / 236 aserciones
API=http://localhost:5500 MAILPIT=http://localhost:8030 SQL_CONTAINER=icash-final-sqlserver-1 \
    node Backend/tests/concurrency/concurrency-check.mjs                     # concurrencia real (14 verificaciones)
API=http://localhost:5500 MAILPIT=http://localhost:8030 SQL_CONTAINER=icash-final-sqlserver-1 API_CONTAINER=icash-final-api-1 \
    node audit/endpoint-audit.mjs                                            # 85 endpoints, 994 verificaciones
cd audit/e2e && npm ci && WEB=http://localhost:4700 MAILPIT=http://localhost:8030 node e2e-walkthrough.mjs   # E2E en Chrome
```

> En Windows, ejecute `ng test` desde una ruta con la unidad en mayúscula (`C:\...`): vitest falla con
> "failed to find the runner" si la ruta llega como `c:/...`. El E2E usa Google Chrome instalado (Playwright, canal `chrome`).

> **Solo entornos aislados.** Estas suites crean usuarios, bloquean cuentas y restablecen contraseñas. La batería,
> la prueba de concurrencia y el E2E funcional se niegan a ejecutarse contra desarrollo (:4200/:5000) o demostración
> (:4300/:5100) salvo `ALLOW_SHARED_ENV=1`. Newman debe recibir siempre `baseUrl` y `mailpitUrl` de un entorno aislado.

Resultados definitivos (2026-12-04, misma versión del código para todas las suites; detalle en [`FINAL_REPORT.md`](FINAL_REPORT.md)):

| Suite | Resultado |
|-------|-----------|
| Backend xUnit | 75/75 OK |
| Frontend vitest + build de producción | 14/14 OK, build sin errores ni advertencias (6 módulos lazy) |
| Auditoría de endpoints (`audit/endpoint-audit.mjs`) | 994/994 verificaciones · 85/85 endpoints · 0 respuestas 5xx |
| Newman (colección Postman) | 177 peticiones, 236 aserciones, 0 fallos · cubre los 85 endpoints de Swagger |
| Concurrencia (`concurrency-check.mjs`) | 14/14 OK |
| E2E en Chrome (`audit/e2e`): admin, gestor, cajero, recuperación, permisos, XSS, Swagger, responsive | 58/58 pasos, 0 errores de consola inesperados, 0 respuestas 5xx |
| Responsive (5 resoluciones × pantallas de los 3 roles) | Sin desplazamiento horizontal (incluye textos largos sin espacios en catálogos) |
| Swagger a través de nginx (`:4200/swagger`) | 85 operaciones visibles |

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

## Interfaz

Identidad visual propia: logotipo SVG original (línea de tendencia con nodos conectados que culmina en un nodo que
emite señal: gestión financiera + conectividad), favicon SVG, tipografía Inter alojada localmente
(`@fontsource-variable/inter`, sin CDN) y paleta corporativa: azul marino `#0F172A`, azul `#2563EB`,
verde petróleo `#0D9488`, fondo `#F4F6FA`, texto `#1E293B` / `#64748B`, bordes `#E2E8F0`.

- **Sistema de diseño** (`Frontend/src/styles.scss` + `shared/components`): Bootstrap 5 compilado desde SCSS con
  tokens centralizados y componentes reutilizables: KPI, etiquetas de estado, tablas (apiladas en móvil), paginación,
  modales, diálogo de confirmación propio, notificaciones, skeleton loaders, estados vacíos, tooltips, mensajes de
  validación junto al campo y gráficos SVG propios (barras, dona y columnas) sin librerías externas.
- **Navegación**: sidebar contraíble con tooltips, opciones agrupadas por categoría (según el módulo de la ruta) y
  menú cargado desde la base de datos según el rol; barra superior con ruta contextual, usuario, rol y cierre de sesión.
- **Dashboard**: KPI, evolución diaria de turnos y recaudación (agrupando los registros que devuelven los endpoints
  existentes `GET /api/turns` y `GET /api/payments`), desempeño de cajeros y gestores, distribución de usuarios y de
  tipos de atención, y detalle completo en pestañas con tablas de altura limitada. Sin datos inventados.
- **Caja**: barra de caja en operación, cola con posición, turno destacado, ficha del cliente, contratos diferenciados
  por estado con importes, operaciones en pestañas con resumen monetario, confirmación de operaciones sensibles e
  historial del turno.
- **Accesibilidad**: navegación por teclado, foco visible, etiquetas asociadas, `aria-live` en notificaciones,
  diálogos con foco inicial, enlace «Saltar al contenido» y respeto de `prefers-reduced-motion`
  (animaciones de 120–180 ms).
- **Fechas**: la API devuelve fechas UTC sin designador de zona; el interceptor `UtcDatesInterceptor` las marca como
  UTC para mostrarlas en la hora local (Ecuador). Antes se mostraban con 5 horas de desfase.

Capturas definitivas de todas las pantallas principales (escritorio 1366×768, tableta 768×1024, móvil 390×844 y Swagger),
generadas con el código definitivo sobre el entorno de demostración, en [`docs/capturas/final/`](docs/capturas/final/);
las del recorrido funcional E2E están en `audit/evidence/e2e-full/`.

## Entorno de demostración

Entorno aislado (otro proyecto Docker: otra red, otra base de datos y otros puertos) con datos ficticios coherentes
para una empresa ecuatoriana de telecomunicaciones. No modifica la base del entorno principal.

```bash
docker compose -p internetcash-demo --env-file demo/demo.env up -d --build
node demo/seed-demo.mjs        # carga los datos a través de la API real (se ejecuta una sola vez)
```

| Servicio | URL |
|----------|-----|
| Aplicación | http://localhost:4300 |
| API / Swagger | http://localhost:5100/swagger |
| Mailpit | http://localhost:8026 |

Usuarios (contraseñas públicas, exclusivas de desarrollo y demostración): `admin2025` / `Admin2025`; gestores `msalazar01`, `dpazmino02`; cajeros `cvelez01`, `jandrade02`,
`pcedeno03` (contraseña `Demo2025X`). Los nombres, correos (`@example.com`) y teléfonos son ficticios, y las cédulas
se generan con dígito verificador inválido a propósito para que no coincidan con personas reales.
Para eliminar el entorno de demostración: `docker compose -p internetcash-demo --env-file demo/demo.env down -v`.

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
- **Login sin enumeración de usuarios:** sin la contraseña correcta, la respuesta (401, mensaje y tiempo) es idéntica para usuarios inexistentes, bloqueados, pendientes o inactivos; el bloqueo no se anuncia y una cuenta bloqueada no revela si la contraseña es correcta (se desbloquea con «¿Olvidó su contraseña?»). Los inicios de sesión de un mismo usuario se serializan (bloqueo de fila) para que el contador de intentos y la sesión única sean consistentes ante peticiones simultáneas.
- **Mínimo privilegio:** contratos, pagos y atenciones (con datos personales del cliente) solo son legibles por cajero y administrador, igual que `/api/clients`; el gestor gestiona cajas, cajeros y turnos.
- **Reglas de caja adicionales:** no se puede desactivar una caja con turnos pendientes o en atención (reasígnelos o anúlelos primero); un gestor no anula turnos que un cajero está atendiendo; un turno solo se reasigna a cajas con cajeros.
- **Script SQL:** `Backend/Database/StoredProcedures.sql` fija `QUOTED_IDENTIFIER` / `ANSI_NULLS` en ON (requerido por los índices filtrados), por lo que puede ejecutarse manualmente con `sqlcmd` sin opciones adicionales.
- **Eliminaciones lógicas** (`isdeleted` + filtros globales de EF Core).
- **Menú dinámico** desde las tablas `menu` / `rolmenu` según el rol.
