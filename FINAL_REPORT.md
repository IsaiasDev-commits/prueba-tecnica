# FINAL_REPORT — InternetCash

Informe definitivo de integración y control de calidad · 2026-12-04 (UTC) · .NET 10 + EF Core 10 + SQL Server 2022 +
Angular 21. Todas las suites se ejecutaron sobre **la misma versión del código** (backend con las correcciones de la
auditoría, frontend con el rediseño integral). Cada cifra remite a un archivo de evidencia en `audit/evidence/`.

Documentos relacionados: [`README.md`](README.md) (uso), [`AUDIT_REPORT.md`](AUDIT_REPORT.md) (auditoría de los 85
endpoints, esperado vs. obtenido), [`audit/FASE2_REVISION.md`](audit/FASE2_REVISION.md) (seguridad y permisos),
[`PLAN.md`](PLAN.md) (avance). Capturas definitivas: [`docs/capturas/final/`](docs/capturas/final/).

---

## 1. Resultado definitivo

| Suite | Resultado | Evidencia | Fecha y hora (UTC) |
|---|---|---|---|
| Instalación limpia en entorno aislado (`icash-final`, BD nueva) | 4/4 migraciones, 22 tablas, 4 SP + 1 función, admin inicial, 13 opciones de menú | `final-clean-install-db.txt` | 04/12 04:40 (repetida desde cero el 11/12 18:36) |
| Migraciones vs. modelo | "No changes have been made to the model since the last migration." | `final-migrations-pending.txt` | 04/12 04:39 |
| xUnit (backend) | **76/76** | `final-xunit.txt` | 11/12 |
| Vitest (frontend) | **14/14** | `final-vitest.txt` | 11/12 19:12 |
| Build de producción Angular | Correcto, **0 advertencias, 0 errores**, 6 módulos lazy (repetido tras el último ajuste del login) | `final-ng-build.txt` | 11/12 19:12 |
| Auditoría de endpoints `audit/endpoint-audit.mjs` | **998/998** verificaciones · **85/85** endpoints · 0 respuestas 5xx | `endpoint-audit-after.txt`, `endpoint-audit-results.json` | 11/12 18:37–18:38 |
| Newman (Postman) | **177 peticiones · 236 aserciones · 0 fallos** | `final-newman.txt` | 11/12 18:37 |
| Concurrencia real `concurrency-check.mjs` | **14/14** | `final-concurrency.txt` | 11/12 18:37 |
| E2E en Chrome (`audit/e2e`, modo funcional, entorno aislado) | **59/59 pasos** (incluye el aviso de cuenta bloqueada en pantalla) · 0 errores de consola inesperados · 0 respuestas 5xx (incluye responsive del administrador a 390 px con la corrección de L1) | `e2e-full-output.txt`, `e2e-full-results.json`, `e2e-full/*.png` | 11/12 (repetido tras el último ajuste del login) |
| Capturas definitivas (solo lectura, entorno demo con datos ficticios) | 43 capturas en `docs/capturas/final/`: administrador 8/8 pasos (05:29), gestor y cajero (05:02), 0 errores de consola | `e2e-screens-admin-results.json`, `e2e-screens-demo-results.json` | 04/12 05:02–05:29 |
| Credenciales documentadas (`admin2025`, `msalazar01`, `cvelez01` en el demo; `admin2025` en desarrollo) | Inicio de sesión 200 y menú propio de cada rol | `final-credentials-check.txt` | 04/12 05:21 |
| Entornos de desarrollo y demostración | Reconstruidos con el código definitivo: migración aplicada y datos conservados (162 y 11 usuarios) | `final-dev-demo-updated.txt` | 04/12 05:01 |
| Login sin mensaje de error duplicado (solo el cuadro del formulario, sin notificación emergente) | Verificado en desarrollo y demo: 0 notificaciones duplicadas | `login-error-sin-duplicado.png`, `e2e-full/login-cuenta-bloqueada.png` | 11/12 |
| Aviso de cuenta bloqueada desplegado en desarrollo y demo | API reconstruida (datos conservados); en el demo, `Imolina40` (bloqueado) recibe 403 «Cuenta bloqueada. Por favor, contacte con el administrador.» | — | 11/12, después de las pruebas |

El E2E funcional cubre: login (validación previa, error genérico), los tres perfiles completos por la interfaz,
recuperación de contraseña con correo real (Mailpit), carga masiva por la interfaz, protección de rutas, permisos de
API, exclusividad de caja con dos navegadores, XSS almacenado, indicador de carga, notificaciones, filtro de fechas del
dashboard, Swagger a través de nginx y responsive en 5 resoluciones × pantallas de los 3 roles. Los 8 errores de
consola registrados son los 4xx provocados a propósito por las pruebas negativas y están clasificados como esperados.

**Veredicto:** todos los requisitos del PDF están cumplidos y verificados, salvo el proceso de entrega (commits y envío
del enlace), que depende de tu autorización, y los puntos opcionales (sección 6). Las incidencias L1–L3 de la
verificación quedaron **resueltas** (sección 7). El desarrollo queda **congelado** a la espera de autorización para entregar.

La corrección final de L1 se limita a una regla CSS encapsulada en el componente de catálogos. El backend no cambió
desde la ejecución de las suites de API (xUnit, auditoría, Newman y concurrencia, 04:58–05:00), y Vitest, el build y el
E2E se repitieron después de esa regla.

---

## 2. Instalación y ejecución

Requisitos: Docker Desktop (o Docker Engine + Compose v2). No hace falta .NET ni Node.js para ejecutar el sistema.

```bash
docker compose up -d --build          # SQL Server + Mailpit + API + Web
curl http://localhost:5000/health     # Healthy
```

| Servicio | URL |
|---|---|
| Aplicación web | http://localhost:4200 |
| API / Swagger | http://localhost:5000/swagger (también http://localhost:4200/swagger) |
| Mailpit (correos de recuperación) | http://localhost:8025 |
| SQL Server | `localhost,1433` · usuario `sa` |

Credenciales iniciales (solo desarrollo): **`admin2025` / `Admin2025`**. Al arrancar, la API aplica las migraciones
(tablas, catálogos, menú por rol, stored procedures) y crea el administrador y un catálogo inicial: 4 servicios,
3 cajas y 4 formas de pago (verificado en la instalación limpia).

Las credenciales por defecto son públicas y solo valen para `Development`: con `ASPNETCORE_ENVIRONMENT=Production`
la API se niega a arrancar si las detecta (`DevelopmentCredentials`). Para otro entorno, copie `.env.example` a `.env`.

**Entorno de demostración** (datos ficticios, otro proyecto Docker y otra BD):
`docker compose -p internetcash-demo --env-file demo/demo.env up -d --build && node demo/seed-demo.mjs`, en
http://localhost:4300. Usuarios: gestores `msalazar01`, `dpazmino02`; cajeros `cvelez01`, `jandrade02`, `pcedeno03`
(contraseña `Demo2025X`); administrador `admin2025` / `Admin2025` (verificado en el demo local, `final-credentials-check.txt`).
Estas contraseñas son públicas y exclusivas de desarrollo y demostración.

**Entorno aislado para pruebas** (instalación limpia sin tocar los datos de desarrollo):
`docker compose -p icash-final --env-file audit/final.env up -d --build` → web :4700, API :5500, Mailpit :8030.

---

## 3. Arquitectura

```
Frontend (Angular 21, nginx) ──/api, /swagger──▶ API (.NET 10) ──EF Core──▶ SQL Server 2022
                                                   └──SMTP──▶ Mailpit
InternetCash.Api            → Controllers, autenticación JWT, Swagger, middleware de errores, health
InternetCash.Infrastructure → EF Core (DbContext, configuraciones, migraciones, filtros de borrado lógico), SP, BCrypt,
                              JWT, SMTP, lector Excel/CSV
InternetCash.Application    → Casos de uso (servicios), DTOs, interfaces (IAppDbContext, IStoredProcedures, ICurrentUser…)
InternetCash.Domain         → Entidades, constantes (roles, estados), reglas de validación puras, excepciones
```

- **Onion:** `Api → Infrastructure → Application → Domain`; Domain no depende de nada.
- **Frontend:** NgModules por funcionalidad (`auth`, `home`, `dashboard`, `admin`, `manager`, `cashier`) cargados con
  `loadChildren`. `authGuard` protege la sesión, `roleGuard` (`canMatch`) el rol y `guestGuard` el login.
  Interceptores: JWT y cabeceras, carga, errores y fechas UTC.
- **Base de datos:** el esquema del PDF con ajustes documentados en PLAN.md §3, más las tablas internas `usersession`,
  `passwordreset`, `cashsession`, `menu` y `rolmenu`.

---

## 4. Endpoints

85 operaciones en Swagger, todas cubiertas por la auditoría y por Postman. El inventario completo, con método, ruta,
roles autorizados y escenarios, está en [`AUDIT_REPORT.md` §3](AUDIT_REPORT.md).

| Recurso | Rutas | Roles |
|---|---|---|
| Autenticación | `POST /api/auth/login`, `forgot-password`, `reset-password` (públicos); `logout`, `GET me` | Público / autenticado |
| Menú y bienvenida | `GET /api/menu`, `GET /api/home/summary` | Autenticado |
| Dashboard | `GET /api/dashboard/users`, `/operations?from&to` | Administrador |
| Usuarios | `/api/users` (+ `pending`, `bulk`, `{id}/status`, `approve`, `reject`) | Admin y gestor (alta/consulta); escritura solo admin |
| Clientes | `/api/clients` (+ `by-identification`, `bulk`, `{id}/status`) | Cajero (lectura también admin) |
| Cajas | `/api/cashes` (+ `{id}/users`, `mine`, `session`, `{id}/open`, `{id}/close`) | Admin y gestor / cajero (operación) |
| Turnos | `/api/turns` (+ `queue/{cashId}`, `call`, `finish`, `cancel`) | Admin y gestor (CRUD) / cajero (operación) |
| Contratos | `/api/contracts` (+ `change-service`, `change-payment-method`, `cancel`) | Cajero (operación); lectura cajero y admin; borrado admin |
| Pagos / atenciones | `/api/payments`, `/api/attentions` | Cajero (alta); lectura cajero y admin; borrado admin |
| Servicios y equipos | `/api/services` (+ `{id}/devices`) | Lectura autenticado; escritura admin |
| Catálogos | `/api/method-payments`, `/api/attention-types`, `/api/catalogs/*` | Lectura autenticado; escritura admin |

---

## 5. Reglas de negocio implementadas y verificadas

1. Máximo 2 cajeros por caja (`sp_assign_user_cash` con `UPDLOCK/HOLDLOCK`); 5 asignaciones simultáneas → 2 éxitos.
2. Una caja la opera un solo cajero a la vez (`cashsession` con índice único filtrado y `sp_open_cash_session`), y cada operación bloquea la sesión de caja en su transacción.
3. Usuarios creados por un gestor quedan `PEN` hasta que un administrador los aprueba (o los rechaza: baja lógica).
4. Username 8–20 caracteres con letras y al menos un número, sin especiales y único (incluidos los eliminados). Contraseña de 8–30 caracteres con número y mayúscula, guardada con BCrypt.
5. Cliente: identificación de 10–13 dígitos, única para siempre; dirección y referencia de 20–100 caracteres; teléfono `09` + 8–11 dígitos.
6. Turnos `XX0000`: el prefijo es el tipo de atención y la secuencia es diaria por tipo (`sp_create_turn`); 20 turnos simultáneos → 20 códigos únicos y consecutivos.
7. Cambio de servicio solo a otra velocidad: el contrato pasa a `SUS` y nace uno `REN` con la misma fecha fin (`sp_change_contract_service`).
8. Cancelación: estado `CAN` y fecha fin igual al momento de la cancelación. Cambio de forma de pago sobre contratos vigentes.
9. Toda operación de caja exige un turno en atención del propio cajero y registra su atención en la misma transacción.
10. Recuperación de contraseña: token de un solo uso (hash SHA-256, 30 min) enviado por correo; desbloquea la cuenta.
11. Seguridad de sesión: una sola sesión por usuario; los JWT se revocan con logout, nuevo login, cambio de rol o contraseña, desactivación, bloqueo o eliminación. Bloqueo tras 3 intentos fallidos, consistente también ante peticiones simultáneas.
12. Login sin enumeración de usuarios (inexistente, pendiente, inactivo y contraseña incorrecta responden igual); una cuenta bloqueada se informa con «Cuenta bloqueada. Por favor, contacte con el administrador.». Mínimo privilegio sobre los datos de clientes.
13. No se desactiva ni elimina una caja con turnos pendientes o en atención; un gestor no anula turnos en atención.
14. Eliminaciones lógicas (`isdeleted` + filtros globales de EF Core) en 11 entidades.
15. Menú dinámico desde `menu`/`rolmenu`: desactivar una opción en la BD la retira del menú sin redesplegar.

---

## 6. Matriz definitiva de cumplimiento del PDF (línea por línea)

Leyenda: **CV** = cumplido y verificado · **INV** = implementado, pero no verificado · **PC** = parcialmente cumplido ·
**NC** = no cumplido · **OP** = opcional.

**Rutas de evidencia:**
- `AUD` = `audit/evidence/endpoint-audit-results.json` (bloque indicado entre paréntesis).
- `E2E` = `audit/evidence/e2e-full-results.json` (paso indicado).
- `NWM` = `audit/evidence/final-newman.txt` (folder indicado).
- `XU` = prueba xUnit indicada.

### Página 1 — Proceso y esquema

| # | Requisito | Estado | Evidencia / archivos |
|---|---|---|---|
| 1 | Duración de 8 h, primer commit, link del repositorio por correo, último commit y notificación | **PC** | Proceso de entrega. Hay un commit inicial ("Versión funcional…"); los cambios posteriores están **sin commit** porque commit/push/correo están prohibidos hasta tu autorización. No verificable técnicamente. |
| 2 | Esquema de BD de ejemplo (modificable) | **CV** | Migraciones `Backend/src/InternetCash.Infrastructure/Persistence/Migrations/*`; 22 tablas en BD limpia (`final-clean-install-db.txt`); cambios justificados en PLAN.md §3 |

### Página 2 — Reglas del negocio

| # | Requisito | Estado | Evidencia / archivos |
|---|---|---|---|
| 3 | Cada caja la manejan como máximo 2 usuarios asignados | **CV** | AUD (08 Cajas: 3.º → 409; 5 simultáneas → 2), E2E «Gestor: asigna dos cajeros», XU `Max_two_cashiers_per_cash`; `sp_assign_user_cash` |
| 4 | Los 2 usuarios no pueden acceder ni operar la caja al mismo tiempo | **CV** | AUD (08 y 13: 8 aperturas simultáneas → 1 dueño), E2E «Cajero 2 no puede abrir la misma caja… (409)», concurrencia 14/14; `CashOperationGuard`, `sp_open_cash_session` |
| 5 | Usuarios administradores, gestores, cajeros y clientes | **CV** | Tabla `rol` (3 roles) + tabla `client`; AUD (06 Catálogos: roles), matriz de roles (01) |
| 6 | Administradores crean gestores y cajeros | **CV** | E2E «Admin: crea gestor y dos cajeros…», AUD (05), NWM folder 03 |
| 7 | Gestores asignan cajeros a las cajas | **CV** | E2E «Gestor: asigna dos cajeros…», AUD (08) |
| 8 | Gestores asignan los turnos por caja | **CV** | E2E «Gestor: genera turnos AC y PS», AUD (09), NWM folder 08 |
| 9 | Cajeros manejan los turnos | **CV** | E2E «Cajero: abre la caja… y llama el turno», «finaliza el turno y anula el siguiente», AUD (10) |
| 10 | Cajeros registran la información de los clientes | **CV** | E2E «Cajero: busca por identificación… y registra al cliente», AUD (11) |
| 11 | Si el cliente ya está registrado se busca por identificación | **CV** | `GET /api/clients/by-identification/{id}` (200/404/400) en AUD (11); E2E búsqueda en caja |
| 12 | Proceso: contratar servicio (datos personales, tipo de servicio, forma de pago) | **CV** | E2E «Cajero: contrata el servicio…», AUD (12), XU `Contract_lifecycle…` |
| 13 | Proceso: pagos | **CV** | E2E «Cajero: registra un pago», AUD (12) |
| 14 | Proceso: cambio del servicio contratado | **CV** | E2E «Cajero: cambio de servicio… (SUS → REN con la misma fecha fin)», AUD (12) |
| 15 | Proceso: cambio de forma de pago | **CV** | E2E «Cajero: cambio de forma de pago», AUD (12) |
| 16 | Proceso: cancelación de contrato | **CV** | E2E «Cajero: cancelación de contrato», AUD (12) |
| 17 | Los clientes se registran una sola vez (validado por identificación) | **CV** | E2E «un segundo registro con la misma identificación es rechazado», AUD (11: duplicado, duplicado de eliminado, 8 simultáneos → 1) |
| 18 | Datos del cliente: nombres, apellidos, identificación, correo, teléfono, dirección, referencia | **CV** | Entidad `Client`; AUD (11: «Cliente con nombres, apellidos…»); formulario de cliente en E2E |
| 19 | Servicio: nombre, descripción, equipos, velocidad (Mbps), precio | **CV** | Entidades `Service` + `Device`; AUD (07); E2E «Admin: crea dos servicios… con equipos» |

### Página 3 — Backend

| # | Requisito | Estado | Evidencia / archivos |
|---|---|---|---|
| 20 | CRUD de usuarios | **CV** | `UsersController`; AUD (05: alta, lectura, edición, estado, borrado lógico) |
| 21 | El administrador crea cajeros y gestores | **CV** | AUD (05: «Admin crea… → 201, ACT»), E2E |
| 22 | El gestor agrega cajeros y gestores, y un administrador debe aprobarlos | **CV** | AUD (05: gestor → PEN; aprobar/rechazar; gestor no aprueba → 403), E2E «Pendiente no puede iniciar sesión…» y «Admin: aprueba al pendiente…» |
| 23 | Username de 8 a 20 caracteres | **CV** | AUD (05: 7 → 400, 8 → 201, 20 → 201, 21 → 400), XU `DomainRulesTests` |
| 24 | Username con letras y al menos un número, sin especiales | **CV** | AUD (05: solo letras, solo números, `_`, espacio, `ñ` → 400), E2E (validación del formulario) |
| 25 | Username no duplicado | **CV** | AUD (05: duplicado, otra capitalización, de usuario eliminado, 6 simultáneos → 1) |
| 26 | Contraseña con ≥1 número, ≥1 mayúscula, 8–30 caracteres | **CV** | AUD (05: 7/8/30/31, sin número, sin mayúscula), XU `DomainRulesTests` |
| 27 | CRUD de clientes | **CV** | `ClientsController`; AUD (11) |
| 28 | Identificación de 10 a 13 dígitos | **CV** | AUD (11: 9 → 400, 10 → 201, 13 → 201, 14 → 400) |
| 29 | Identificación solo con números | **CV** | AUD (11: letras, guion, espacios → 400); CHECK `CK_client_identification` |
| 30 | Dirección de 20 a 100 caracteres | **CV** | AUD (11: 19 → 400, 20 → 201, 100 → 201, 101 → 400) |
| 31 | Referencia de 20 a 100 caracteres | **CV** | AUD (11: 19/20/101) |
| 32 | Teléfono ≥10 dígitos, solo números, empieza con 09 | **CV** | AUD (11: `08…`, 9 dígitos, letras, `+593` → 400; 10 y 13 → 201) |
| 33 | CRUD de turnos | **CV** | `TurnsController`; AUD (09: crear, leer, reasignar, borrado lógico) |
| 34 | Descripción del turno de 6 "dígitos" | **CV** | Interpretado como 6 caracteres, según la línea siguiente del PDF (2 letras + 4 números); CHECK `CK_turn_description`; AUD (15: formato en BD) |
| 35 | Descripción = 2 mayúsculas + 4 números | **CV** | AUD (09 y 15), XU `TurnRules` |
| 36 | Descripción según el tipo de atención (AC0001, PS0001…) | **CV** | AUD (09: prefijos AC, PS, CS, CC, CF, CA), E2E (AC0002, PS0002) |
| 37 | CRUD de contrato | **CV** | `ContractsController`; AUD (12) |
| 38 | Cambio de servicio por mayor o menor velocidad: el contrato cambia de estado (VIG → SUS), nace un registro de renovación (REN) y la fecha final se mantiene | **CV** | AUD (12: `enddate` idéntico en BD; misma velocidad → 400), E2E; `sp_change_contract_service` |
| 39 | Cancelación: se actualiza el estado y la fecha fin | **CV** | AUD (12: CAN, fecha fin = ahora), E2E |
| 40 | Cambio de forma de pago | **CV** | AUD (12), E2E |
| 41 | DDD u Onion | **CV** | Referencias entre proyectos `Api → Infrastructure → Application → Domain` (archivos `.csproj`); Domain sin dependencias |
| 42 | Eliminaciones lógicas | **CV** | `HasQueryFilter(!IsDeleted)` en `Configurations.cs`; AUD: `isdeleted = 1` en BD para 9 entidades y 404 posterior en 11 |
| 43 | Swagger | **CV** | E2E «Swagger a través de nginx: 85 operaciones»; `audit/evidence/swagger.json` |
| 44 | Entity Framework (obligatorio) | **CV** | EF Core 10, 4 migraciones aplicadas en BD limpia |
| 45 | Stored procedures o funciones (al menos 1) | **CV** | 4 SP + `fn_turns_attended` (AUD 15: existen; se ejecutan en asignación, apertura, turnos, cambio de servicio y bienvenida) |

### Página 4 — Frontend

| # | Requisito | Estado | Evidencia / archivos |
|---|---|---|---|
| 46 | Interfaces mínimas para login y entrada al dashboard o página principal | **CV** | E2E (login → `/home`); capturas `escritorio-login.png`, `*-inicio.png` |
| 47 | Login: permitir recuperar la contraseña | **CV** | E2E «Recuperación: solicitud, correo en Mailpit, nueva contraseña y login» (token de un solo uso) |
| 48 | Login: validar los datos ingresados antes de consumir el servicio | **CV** | E2E «Login: validación previa (campos vacíos no consumen el servicio)»: 0 peticiones |
| 49 | Login: validar los datos de entrada | **CV** | E2E (mensajes de campo en login y en el formulario de usuario); `app-validators.spec.ts` (vitest) |
| 50 | Bienvenida con los datos del usuario (todos los usuarios) | **CV** | E2E «Admin: login, bienvenida…» (encabezado «Bienvenido»); capturas de inicio de los 3 roles (`escritorio-*-inicio.png`) |
| 51 | Total de turnos atendidos en el día (gestor: los asignados por él; administrador: total) | **CV** | AUD (14: cajero, gestor y admin = conteo en BD); E2E «Cajero: la bienvenida muestra los turnos atendidos hoy (= API)»; KPI en capturas del gestor/admin |
| 52 | Gestor: usuarios creados pendientes de aprobación | **CV** | E2E «Gestor: la bienvenida muestra sus usuarios pendientes de aprobación»; AUD (14); captura `escritorio-manager-inicio.png` |
| 53 | Dashboard solo para el administrador | **CV** | AUD (matriz: gestor/cajero → 403); E2E (gestor y cajero redirigidos desde `/dashboard`) |
| 54 | Indicadores de usuarios (sesión activa/inactiva, bloqueados, etc.) | **CV** | AUD (14: bloqueados, pendientes, inactivos, eliminados, total = BD); E2E «dashboard con indicadores» |
| 55 | Indicadores de cajas, cajeros y gestores con filtros de fecha | **CV** | AUD (14: = BD, rango, desde > hasta → 400); E2E «Admin: dashboard con filtro de fechas (desde/hasta)» |
| 56 | Administrador: actualizar los campos de cajeros y gestores | **CV** | E2E «Admin: cambia estado… y edición del nombre por el formulario» |
| 57 | Administrador: actualizar el estado | **CV** | E2E (selector de estado de la fila: ACT → INA → ACT, con notificación) |
| 58 | Administrador: carga masiva de gestores y cajeros (.xlsx o .csv) | **CV** | E2E (CSV por la interfaz: 2 creadas, 1 error); AUD (05: CSV y XLSX); NWM folder 03 |
| 59 | Interfaz de asignación de turnos del gestor | **CV** | E2E «Gestor: genera turnos AC y PS»; captura `escritorio-manager-turnos.png` |
| 60 | Interfaz de procesos de caja (solo cajero) | **CV** | E2E (operaciones de caja completas); gestor redirigido desde `/cashier/cash` |
| 61 | Mantenimiento de clientes (solo cajero): actualizar campos | **CV** | E2E «Cajero: mantenimiento de clientes, edición…» |
| 62 | Mantenimiento de clientes: actualizar estado | **CV** | E2E (interruptor Activo/Inactivo de la fila, con notificación) |
| 63 | Mantenimiento de clientes: carga masiva (.xlsx o .csv) | **CV** | E2E (CSV por la interfaz); AUD (11: CSV `;` con cabeceras en español, XLSX) |
| 64 | **El menú debe cargarse desde la base de datos según el rol** | **CV** | E2E (menú de la UI = `GET /api/menu`); AUD (14: igual a `rolmenu` y desactivar en BD lo retira) |
| 65 | Menú en navbar o sidebar | **CV** | Sidebar (`layout.components.ts`); capturas |
| 66 | Desarrollo modularizado (obligatorio) | **CV** | NgModules por funcionalidad; el build genera chunks `admin-module`, `manager-module`, `cashier-module`, etc. (`final-ng-build.txt`) |
| 67 | Las rutas llaman a los módulos (obligatorio) | **CV** | `loadChildren` en `app-routing-module.ts`; chunks lazy en el build |
| 68 | Protección de rutas (obligatorio) | **CV** | E2E (sin sesión → login; gestor y cajero redirigidos desde rutas ajenas); `guards.spec.ts` (vitest) |
| 69 | Interceptor que adjunta JWT y cabeceras en todas las peticiones | **OP** (implementado) | `AuthInterceptor` (Authorization, Accept, Accept-Language, X-Request-Id); toda la sesión E2E autenticada depende de él. Las cabeceras distintas de Authorization no se verificaron explícitamente. |

### Página 5 — Consideraciones y entrega

| # | Requisito | Estado | Evidencia / archivos |
|---|---|---|---|
| 70 | Mensajes de error y de éxito | **CV** | E2E (alerta de error en login; notificaciones `.toast-success` al cambiar estados) |
| 71 | Loading que indique que el sistema procesa la solicitud | **CV** | E2E «Indicador de carga visible…» («Procesando…» visible y oculto al terminar) |
| 72 | Plantilla de diseño de su elección | **CV** | Bootstrap 5 (SCSS) + sistema de diseño propio; capturas |
| 73 | Dockerizar backend y frontend garantizando su comunicación | **CV** | Instalación limpia `icash-final`: web → nginx → `/api` y `/swagger` hacia `api:8080` (proxy 401 sin token, 200 con token; Swagger por :4700) |
| 74 | Repositorio con carpetas `Backend` y `Frontend` | **CV** | Estructura del repositorio (publicación pendiente de tu autorización, ver #1) |
| 75 | Script de los stored procedures o funciones usados | **CV** | `Backend/Database/StoredProcedures.sql` (fuente única embebida en la migración) |
| 76 | Postman con el CRUD de cada tabla y las funciones de registro de usuarios y login | **CV** | `Postman/InternetCash.postman_collection.json`: 85/85 endpoints, 177 peticiones, 236 aserciones, 0 fallos |

**Resumen:** 74 requisitos CV · 1 OP · 1 PC (proceso de entrega pendiente de autorización) · 0 INV · 0 NC.

---

## 7. Observaciones pendientes, limitaciones y recomendaciones para producción

| # | Gravedad | Descripción | Estado |
|---|---|---|---|
| L1 | Baja | Responsive: en `/admin/catalogs` a 390 px, una descripción de **50 caracteres sin espacios** ensanchaba la tabla (574 px). | ✅ **Resuelta**: `overflow-wrap: anywhere` encapsulado en el componente de catálogos, solo en las celdas de datos (no en las acciones). No altera el diseño: solo parte palabras que no caben. Verificado con el E2E 58/58 sobre la misma BD que provocaba el desbordamiento y con la captura `390x844-admin-catalogos.png`. Diagnóstico previo: `final-responsive-catalogs-diagnostico.txt` |
| L2 | Informativa | Las capturas del administrador se habían tomado sobre `icash-final` (datos de prueba). | ✅ **Resuelta**: regeneradas sobre el demo con datos ficticios coherentes (8/8, 05:29) |
| L3 | Media (entorno local) | La cuenta `admin2025` del demo quedó bloqueada durante la verificación (su contraseña se había cambiado antes por un recorrido de recuperación de la sesión de rediseño, y mis capturas intentaron 3 veces con `Admin2025`). | ✅ **Resuelta con tu autorización**: restaurada a `Admin2025` y desbloqueada mediante el flujo oficial de recuperación (correo en el Mailpit demo, token de un solo uso). Estado `ACT`, 0 intentos (`final-demo-admin-restore.txt`). Prevención: las suites que crean usuarios, bloquean cuentas o restablecen contraseñas (`endpoint-audit.mjs`, `concurrency-check.mjs` y el E2E funcional) **se niegan a ejecutarse** contra desarrollo (:4200/:5000) o demostración (:4300/:5100) salvo `ALLOW_SHARED_ENV=1`; el modo de capturas es de solo lectura. Newman no admite esa salvaguarda: ejecútelo con `--env-var baseUrl` de un entorno aislado. |
| O1 | Baja | Fechas UTC sin designador "Z" (compensado por `UtcDatesInterceptor`). | Aceptada |
| O4 | Media (producción) | Sin limitación de tasa por IP: el bloqueo por usuario permite bloquear cuentas conocidas a propósito. | Recomendación: rate limiting (ASP.NET `RateLimiter` o proxy/WAF) |
| O5 | Baja | La recuperación de contraseña desbloquea la cuenta (requiere acceso al correo). | Aceptada, documentada |
| O8 | Informativa | Aprobaciones simultáneas: idempotentes, estado final consistente. | Aceptada |
| R1 | Recomendación | El JWT se guarda en `localStorage`: depende de que no haya XSS (verificado: la UI escapa todo y no usa `innerHTML`). Alternativa para producción: cookie `HttpOnly` + `SameSite`. | Recomendación |
| R2 | Recomendación | Producción: HTTPS en nginx, secretos fuera de `docker-compose.yml` (`.env`), SMTP real y SQL Server con usuario de mínimo privilegio en lugar de `sa`. | Recomendación |
| R3 | Informativa | Application referencia las abstracciones de EF Core (`DbSet` en `IAppDbContext`): Onion pragmática, sin repositorios genéricos. | Decisión de diseño |
| R4 | Informativa | Una sola sesión por usuario: iniciar sesión en otro navegador o equipo cierra la anterior (por diseño; también afecta a pruebas que comparten el usuario `admin2025`). | Comportamiento esperado |

---

## 8. Defectos encontrados y corregidos (todas las fases)

| # | Defecto | Corrección | Verificación |
|---|---|---|---|
| H1 | Carga masiva sin archivo → 500 | 400 con error de campo `file` | AUD, NWM 15 |
| H2 | **Bloqueo por 3 intentos evadible con peticiones simultáneas** | Serialización por fila del usuario (`LockUserAsync`) | AUD (8 simultáneas → BLO, 3 fallos contados) |
| H3 | Logins simultáneos → varias sesiones activas | Misma serialización | AUD (1 sesión, 1 JWT válido) |
| H4 | Precio o pago de 0.001 guardado como 0,00 | Validación del valor redondeado | AUD, XU, NWM 15 |
| H5 | Formas de pago duplicadas con altas simultáneas | Índice único filtrado + migración que depura duplicados previos | AUD (6 simultáneas → 1) |
| H6 | Servicios duplicados simultáneos → 500 | Traducción a 409 | AUD |
| H7 | Cajero leía turnos de cajas ajenas | 404 | AUD, XU, NWM 15 |
| H8 | Turno reasignable a caja sin cajeros | 400 | AUD, XU, NWM 15 |
| H9 | Gestor anulaba turnos en atención | Solo turnos `PEN` sin la caja | AUD, XU, NWM 15 |
| H10 | Dashboard contaba eliminados y anulados (`IgnoreQueryFilters` propagado) | Consultas separadas | AUD (= BD), XU |
| O2 | Enumeración de usuarios en el login (código, mensaje, tiempo) | Respuesta idéntica sin la contraseña correcta. Por decisión posterior (11/12), la cuenta bloqueada se informa con «Cuenta bloqueada. Por favor, contacte con el administrador.», igual acierte o no la contraseña | AUD, XU, NWM 15, E2E |
| O3 | Gestor leía datos personales de clientes | Lecturas solo para cajero y admin | AUD (matriz), NWM 15, E2E |
| O7 | Caja desactivable con turnos pendientes | 400 con mensaje claro; la reasignación sigue funcionando | AUD, XU (2), NWM 15 |

---

## 9. Reproducción de las pruebas

```bash
docker compose -p icash-final --env-file audit/final.env up -d --build   # instalación limpia aislada
./dn.sh dotnet test InternetCash.sln                                    # xUnit (SDK .NET 10 en contenedor)
cd Frontend && npx ng test --watch=false && npx ng build --configuration production
npx newman run Postman/InternetCash.postman_collection.json --working-dir Postman \
    --env-var baseUrl=http://localhost:5500 --env-var mailpitUrl=http://localhost:8030
API=http://localhost:5500 MAILPIT=http://localhost:8030 SQL_CONTAINER=icash-final-sqlserver-1 \
    node Backend/tests/concurrency/concurrency-check.mjs
API=http://localhost:5500 MAILPIT=http://localhost:8030 SQL_CONTAINER=icash-final-sqlserver-1 API_CONTAINER=icash-final-api-1 \
    node audit/endpoint-audit.mjs && node audit/build-report.mjs
cd audit/e2e && npm ci && WEB=http://localhost:4700 MAILPIT=http://localhost:8030 node e2e-walkthrough.mjs
MODE=screens WEB=http://localhost:4300 MANAGER=msalazar01:Demo2025X CASHIER=cvelez01:Demo2025X \
    OUT=../../docs/capturas/final node e2e-walkthrough.mjs              # capturas (solo lectura; permitido sobre el demo)
```

Notas:
- La batería y el E2E crean datos con un sufijo único por ejecución; las invariantes globales de BD (bloque 15)
  suponen datos creados con el código actual.
- El E2E usa Google Chrome instalado. En Windows, `ng test` debe ejecutarse desde una ruta `C:\…` con mayúscula.
- Nunca ejecute estas suites contra los entornos de desarrollo o demostración: crean usuarios, bloquean cuentas y
  restablecen contraseñas. La batería, la concurrencia y el E2E funcional abortan (código 2) si se apuntan a
  :4200/:4300/:5000/:5100; Newman debe recibir siempre `baseUrl` y `mailpitUrl` de un entorno aislado.

---

## 10. Entornos Docker al cierre

| Proyecto | Estado | Uso |
|---|---|---|
| `internetcash` (:4200 / :5000) | Reconstruido con el código definitivo; datos conservados | Desarrollo |
| `internetcash-demo` (:4300 / :5100) | Reconstruido con el código definitivo; datos conservados; `admin2025` restaurado y operativo | Demostración |
| `icash-final` (:4700 / :5500) | **Eliminado** tras verificar que su volumen era independiente; la evidencia está en `audit/evidence/` y se recrea con `audit/final.env` | — |
| `internetcash-audit`, `icash-auditfinal`, `icash-fase2` | **Eliminados** (contenedores, red y volumen propio; se verificó antes que ningún volumen fuera compartido) | — |
