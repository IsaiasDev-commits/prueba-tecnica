# PLAN — Gestión de Caja ISP (.NET 10 + Angular + SQL Server)

> Estado: `[ ]` pendiente · `[~]` en curso · `[x]` completado y verificado (compila + pruebas)

---

## 1. Matriz de requisitos (PDF → implementación)

| ID | Requisito (PDF) | Implementación | Verificación |
|----|-----------------|----------------|--------------|
| **NEG-01** | Cada caja la manejan **máximo 2 usuarios** asignados | `sp_assign_user_cash` (UPDLOCK/HOLDLOCK) + PK compuesta `usercash` | Test SP / Postman |
| **NEG-02** | Los 2 usuarios **no pueden operar la caja al mismo tiempo** | Tabla `cashsession` + índice único filtrado `WHERE enddate IS NULL` + `sp_open_cash_session` + validación de sesión activa en cada operación de caja | Postman (2º cajero recibe 409) |
| NEG-03 | Roles: administrador, gestor, cajero (clientes en tabla `client`) | Tabla `rol` + JWT con claim de rol + `[Authorize(Roles=...)]` | Tests / Postman |
| NEG-04 | Admin crea gestores y cajeros | `POST /api/users` (admin → estado ACT, aprobado automáticamente) | Tests |
| NEG-05 | Gestor asigna cajeros a cajas y turnos por caja | `POST /api/cashes/{id}/users`, `POST /api/turns` | Postman / UI |
| NEG-06 | Cajero maneja turnos y registra clientes; búsqueda por identificación | `GET /api/clients/by-identification/{id}` + módulo cajero | UI |
| NEG-07 | Procesos de caja: contratar, pagos, cambio de servicio, cambio forma de pago, cancelación | `ContractsController` / `PaymentsController` vinculados al turno en atención | Tests / UI |
| NEG-08 | Cliente se registra una sola vez (identificación única) | Índice único + validación de servicio | Tests |
| NEG-09 | Datos de cliente: nombres, apellidos, identificación, correo, teléfono, dirección, referencia | Entidad `Client` | — |
| NEG-10 | Servicio: nombre, descripción, equipos, velocidad (Mbps), precio | `Service` + `Device` (1:N) + `speedmbps` | — |
| **BE-01** | Admin crea cajeros y gestores | ver NEG-04 | Tests |
| BE-02 | Gestor crea cajeros/gestores → requiere aprobación de admin | Estado `PEN`; `POST /api/users/{id}/approve` / `reject` (solo admin) | Tests |
| BE-03 | Username 8–20 caracteres | Validador de dominio `UserRules` | Tests unitarios |
| BE-04 | Username letras + al menos un número, sin especiales | Regex `^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{8,20}$` | Tests unitarios |
| BE-05 | Username no duplicado | Índice único + validación | Tests |
| BE-06 | Password: ≥1 número, ≥1 mayúscula, 8–30 | Regex `^(?=.*\d)(?=.*[A-Z]).{8,30}$` + BCrypt | Tests unitarios |
| BE-07 | Identificación 10–13 dígitos, solo números | `ClientRules` | Tests unitarios |
| BE-08 | Dirección 20–100 caracteres | `ClientRules` | Tests unitarios |
| BE-09 | Referencia 20–100 caracteres | `ClientRules` | Tests unitarios |
| BE-10 | Teléfono ≥10 dígitos, solo números, empieza con 09 | Regex `^09\d{8,11}$` (máx. 13 por esquema) | Tests unitarios |
| BE-11 | Turno: descripción 6 caracteres = 2 letras mayúsculas + 4 números | `TurnRules` + `CHECK` en BD | Tests |
| BE-12 | Prefijo del turno según tipo de atención (AC0001, PS0001…) | `sp_create_turn` genera secuencia diaria por tipo con bloqueo | Postman |
| BE-13 | Cambio de servicio: contrato actual → `SUS`, nuevo registro `REN`, misma fecha fin | `sp_change_contract_service` (transaccional) | Postman / Tests |
| BE-14 | Cancelación: actualiza estado (`CAN`) y fecha fin | `ContractService.CancelAsync` | Tests |
| BE-15 | Cambio de forma de pago | `ContractService.ChangePaymentMethodAsync` | Tests |
| BE-16 | DDD u Onion | Domain / Application / Infrastructure / Api | Estructura |
| BE-17 | Eliminaciones lógicas | `isdeleted` + filtros globales EF (`HasQueryFilter`) | Tests |
| BE-18 | Swagger | Swashbuckle con esquema Bearer | `/swagger` |
| BE-19 | Entity Framework (obligatorio) | EF Core 10 + SQL Server + migraciones | Build |
| BE-20 | Al menos 1 SP / función | 4 SP + 1 función (`Backend/Database/StoredProcedures.sql`) | Postman |
| **FE-01** | Login con recuperación de contraseña | `/auth/login`, `/auth/forgot-password`, `/auth/reset-password` (email real vía SMTP → Mailpit) | UI |
| FE-02 | Validar datos ingresados antes de consumir el servicio | Reactive Forms + validadores, botón deshabilitado | UI |
| FE-03 | Validar datos de entrada | Validadores espejo de las reglas del backend | UI |
| FE-04 | Bienvenida con datos del usuario (todos) | `WelcomeComponent` + `GET /api/home/summary` | UI |
| FE-05 | Turnos atendidos hoy (cajero: propios, gestor: asignados por él, admin: total) | `GET /api/home/summary` | UI |
| FE-06 | Gestor: usuarios creados pendientes de aprobación | Sección en bienvenida | UI |
| FE-07 | Dashboard admin: indicadores de usuarios (sesión activa/inactiva, bloqueados, etc.) | `GET /api/dashboard/users` | UI |
| FE-08 | Dashboard admin: indicadores de cajas, cajeros y gestores con filtro de fechas | `GET /api/dashboard/operations?from&to` | UI |
| FE-09 | Admin: actualizar campos de cajeros/gestores | Módulo `admin` → usuarios | UI |
| FE-10 | Admin: actualizar estado | `PATCH /api/users/{id}/status` | UI |
| FE-11 | Admin: carga masiva de usuarios (.xlsx/.csv) | `POST /api/users/bulk` (ClosedXML / CSV) | UI / Postman |
| FE-12 | Gestor: interfaz de asignación de turnos | Módulo `manager` | UI |
| FE-13 | Cajero: interfaz de procesos de caja | Módulo `cashier` → caja | UI |
| FE-14 | Cajero: mantenimiento de clientes (campos, estado, carga masiva) | Módulo `cashier` → clientes | UI |
| FE-15 | **Menú cargado desde BD según rol** (navbar/sidebar) | Tablas `menu` / `rolmenu` + `GET /api/menu` + sidebar | UI |
| FE-16 | Desarrollo modularizado (obligatorio) | NgModules: core, shared, auth, home, dashboard, admin, manager, cashier | Build |
| FE-17 | Rutas con llamados a módulos (obligatorio) | `loadChildren` lazy loading | Build |
| FE-18 | Protección de rutas (obligatorio) | `AuthGuard` + `RoleGuard` (+ validación backend) | UI |
| FE-19 | Interceptor JWT/cabeceras | `AuthInterceptor` + `ErrorInterceptor` + `LoadingInterceptor` | UI |
| FE-20 | Mensajes de error y éxito | Servicio de toasts (Bootstrap) | UI |
| FE-21 | Loading | Overlay global vía interceptor | UI |
| FE-22 | Plantilla de diseño | Bootstrap 5 + Bootstrap Icons | UI |
| **ENT-01** | Dockerizar backend y frontend con comunicación | `docker-compose.yml` (sqlserver, mailpit, api, web con proxy nginx `/api`) | `docker compose up` |
| ENT-02 | Estructura de carpetas `Backend` / `Frontend` | Raíz del repo | — |
| ENT-03 | Script de SP / funciones | `Backend/Database/StoredProcedures.sql` | — |
| ENT-04 | Postman con CRUD de cada tabla + registro de usuarios + login | `Postman/InternetCash.postman_collection.json` | Newman |

---

## 2. Arquitectura

```
Backend/
  InternetCash.sln
  src/
    InternetCash.Domain          → Entidades, constantes de dominio, reglas (validadores puros), excepciones
    InternetCash.Application     → Casos de uso (servicios), DTOs, interfaces (IAppDbContext, ICurrentUser, ...)
    InternetCash.Infrastructure  → EF Core (DbContext, configuraciones, migraciones, seed), JWT, BCrypt,
                                   SMTP, lectura Excel/CSV, llamadas a SP
    InternetCash.Api             → Controllers REST, middleware de errores, Swagger, autenticación
  tests/
    InternetCash.Tests           → xUnit: reglas de dominio y servicios
  Database/StoredProcedures.sql
Frontend/                        → Angular (NgModules + lazy loading) + Bootstrap 5
Postman/
docker-compose.yml
```

Dependencias (Onion): `Api → Infrastructure → Application → Domain`. Domain no depende de nada.

### Seguridad
- JWT (HS256) con claims `sub`, `role`, `sid` (id de sesión). Cada petición valida que la sesión siga activa en BD → logout real y métrica de “sesión activa”.
- BCrypt para contraseñas. 3 intentos fallidos → estado `BLO` (bloqueado).
- Usuarios `PEN`, `INA`, `BLO` o eliminados no pueden iniciar sesión.
- Recuperación de contraseña: token aleatorio (solo se guarda su hash SHA-256), expira en 30 min, un solo uso, enviado por SMTP.

### Concurrencia de cajas
1. `usercash` limita 2 usuarios por caja (SP con `UPDLOCK, HOLDLOCK` en transacción serializable).
2. `cashsession`: el cajero “abre” la caja; índice único filtrado garantiza **una sola sesión abierta por caja** a nivel de BD; las sesiones sin actividad > 30 min se liberan automáticamente al intentar abrir.
3. Toda operación de caja (atender turno, contratar, pagar, etc.) verifica que el cajero tenga la sesión abierta de la caja del turno.
4. `rowversion` en `contract` y `turn` para concurrencia optimista en EF.

---

## 3. Modelo de base de datos (SQL Server)

Basado en el esquema del PDF, con ajustes justificados:

| Tabla | Cambios respecto al esquema |
|-------|-----------------------------|
| `rol`, `userstatus` | Sin cambios. Estados: ACT, INA, BLO, PEN |
| `user` | + `fullname`, `failedattempts`, `lastlogin`, `isdeleted`; `userapproval`/`dateapproval` anulables; `password` almacena hash |
| `usersession` | **Nueva**: sesiones de login (activo/inactivo para dashboard, logout) |
| `passwordreset` | **Nueva**: tokens de recuperación |
| `menu`, `rolmenu` | **Nuevas**: menú dinámico por rol |
| `cash`, `usercash` | `usercash` + `assigndate`, `assignedby` |
| `cashsession` | **Nueva**: bloqueo de uso exclusivo de la caja |
| `turn` | + `attentiontype_attentiontypeid`, `attentionstatus_statusid` (estado del turno), `turndate`, `isdeleted`, `rowversion`. Único (`description`,`turndate`) |
| `attention` | + `usercashierid`, `attentiondate`, `detail` |
| `attentiontype` | AC Atención al cliente, CS Contratación, CC Cambio de servicio, CF Cambio forma de pago, CA Cancelación, PS Pago de servicio |
| `attentionstatus` | PEN Pendiente, EAT En atención, ATE Atendido, ANU Anulado |
| `client` | + `active`, `isdeleted`, `creationdate`, `usercreate`. `identification` único |
| `service` | + `speedmbps`; `price` DECIMAL(10,2); + `active`, `isdeleted` |
| `device` | + `isdeleted` |
| `contract` | + `previouscontractid`, `usercreate`, `creationdate`, `isdeleted`, `rowversion` |
| `statuscontract` | VIG Vigente, REN Renovación de servicio, SUS Sustituido, CAN Cancelado |
| `methodpayment` | + `isdeleted`. Efectivo, Tarjeta crédito, Tarjeta débito, Transferencia |
| `payments` | + `contract_contractid`, `amount`, `methodpayment_methodpaymentid`, `usercashierid`, `isdeleted` |

### Stored procedures / funciones
- `sp_assign_user_cash` — asigna cajero a caja respetando máximo 2.
- `sp_open_cash_session` — abre la caja en exclusiva (libera sesiones caducadas).
- `sp_create_turn` — genera código `XX0000` secuencial por tipo y día y crea el turno.
- `sp_change_contract_service` — SUS + nuevo contrato REN con la misma fecha fin.
- `fn_turns_attended_today(@userid, @rolname)` — total de turnos atendidos hoy según rol.

---

## 4. Fases y tareas

### Fase 0 — Preparación
- [x] Analizar PDF y generar matriz de requisitos
- [x] Diseñar arquitectura y modelo de BD
- [x] Estructura de carpetas, `.gitignore`, solución .NET 10

### Fase 1 — Backend: dominio y persistencia
- [x] Entidades de dominio y reglas de validación
- [x] DbContext, configuraciones EF, filtros de eliminación lógica, seed
- [x] Migración inicial + SP / función en migración y script
- [x] Build + tests de reglas

### Fase 2 — Backend: aplicación y API
- [x] Auth: login, logout, me, forgot/reset password (SMTP), bloqueo por intentos
- [x] Menú por rol
- [x] Usuarios: CRUD, aprobación, estado, carga masiva
- [x] Clientes: CRUD, estado, búsqueda por identificación, carga masiva
- [x] Cajas: CRUD, asignación de cajeros (SP), apertura/cierre de sesión (SP)
- [x] Turnos: CRUD, generación (SP), atender / finalizar / anular
- [x] Servicios + equipos, formas de pago, tipos de atención, catálogos
- [x] Contratos: crear, cambio de servicio (SP), cambio forma de pago, cancelación
- [x] Pagos y atenciones
- [x] Home summary (función SQL) y dashboard admin
- [x] Swagger, middleware de errores, CORS
- [x] Build + tests de servicios (54 pruebas xUnit OK en la entrega inicial; 65 tras la auditoría)

### Fase 3 — Frontend
- [x] Proyecto Angular 21 (NgModules, zone.js), Bootstrap 5 + Bootstrap Icons, estructura core/shared/layout/features
- [x] Interceptores (JWT + cabeceras, loading, errores/401), guards (auth, rol con canMatch, invitado), toasts
- [x] Auth module: login (validación previa), recuperar y restablecer contraseña
- [x] Layout con sidebar cargado desde BD (`GET /api/menu`)
- [x] Home (bienvenida por rol + pendientes de aprobación), Dashboard admin (usuarios + operaciones con filtro de fechas)
- [x] Admin: usuarios (edición, estado, aprobación, carga masiva), cajas, servicios, catálogos
- [x] Gestor: asignación de cajeros, turnos, registro de usuarios pendientes
- [x] Cajero: procesos de caja, mantenimiento de clientes (estado, carga masiva)
- [x] Build de producción (módulos lazy en chunks separados) + 10 pruebas unitarias (vitest)

### Fase 4 — Entrega
- [x] Dockerfiles + docker-compose (sqlserver, mailpit, api, web con proxy nginx `/api`)
- [x] Prueba end-to-end con `docker compose up` (UI en Chrome: 23 pasos, 0 errores de consola; script local, fuera del repo)
- [x] Script de SP en `Backend/Database`
- [x] Colección Postman + ejecución con Newman (entrega inicial: 127 peticiones / 171 aserciones; tras la auditoría: 141 / 191, 0 fallos)
- [x] README con instrucciones
- [x] Verificación final de la matriz de requisitos

---

## 5. Verificación final

| Área | Evidencia |
|------|-----------|
| Reglas BE-03..BE-11 | `DomainRulesTests` (xUnit) + validadores Angular espejo (`app-validators.spec.ts`) |
| NEG-01 / NEG-02 concurrencia de cajas | `CashFlowTests`, `AuditRegressionTests`, Postman (409) y `concurrency-check.mjs` (peticiones paralelas reales) |
| BE-12 turnos por tipo | Postman (código `AC####`/`PS####`) + E2E UI (`CS####`) |
| BE-13..BE-15 contratos | `Contract_lifecycle...` (xUnit) + Postman carpeta 11 + E2E UI |
| BE-20 SP/función | 4 SP + `fn_turns_attended` ejecutados contra SQL Server por Newman |
| FE-01..FE-22 | Recorrido E2E en navegador (admin, gestor, cajero, recuperación de contraseña) |
| ENT-01 Docker | `docker compose up -d --build` → web :4200, API :5000, Mailpit :8025 |

### Notas
- El SDK de .NET 10 no está instalado en la máquina de desarrollo; la compilación y las pruebas se ejecutan con el SDK oficial en contenedor (`dn.sh`).
- CRUD por tabla y excepciones justificadas: ver README, sección "CRUD por tabla".

---

## 6. Auditoría final (2026-12-04)

| # | Hallazgo | Corrección | Verificación ejecutada |
|---|----------|------------|------------------------|
| 1 | Cambiar rol o contraseña no invalidaba sesiones/JWT | `UserAppService.UpdateAsync` cierra las sesiones (`SessionTerminator`) cuando cambia el rol o la contraseña | xUnit `Role_change_invalidates_sessions`, `Password_change_invalidates_sessions`, `Update_without_role_or_password_change_keeps_session`; Postman carpeta 14 (JWT anterior → 401) |
| 2 | Turnos `EAT` abandonados (logout, desactivación, sesión de caja expirada) | `SessionTerminator.ReleaseCashAsync` devuelve los turnos a `PEN` en logout, nuevo login, desactivación, eliminación, cambio de rol/contraseña y reset; `sp_open_cash_session` lo hace con sesiones abandonadas (migración `AuditFixes`) | xUnit (logout, desactivación, nuevo login); Postman carpeta 14; `concurrency-check.mjs` (logout concurrente y sesión abandonada > 30 min contra SQL Server) |
| 3 | Verificación de caja "comprobar y luego actuar", sin bloqueo | `CashOperationGuard.BeginAsync/BeginTurnAsync`: transacción + `UPDATE cashsession ... WHERE enddate IS NULL` (verifica y bloquea en una sentencia); el cierre toma su fecha después de obtener el bloqueo | xUnit `Cash_operation_after_logout_is_rejected`, `Turn_operations_require_the_cash_session_lock`; `concurrency-check.mjs`: apertura simultánea (1 dueño), llamadas simultáneas (1 turno EAT), 15 operaciones + logout simultáneos (0 operaciones posteriores al cierre) |
| 4 | Token de recuperación: lectura y escritura no atómicas | `passwordreset.usedat` como token de concurrencia; primero se consume el token y luego se cambia la contraseña, en una transacción | xUnit `Reset_token_cannot_be_consumed_twice_concurrently`; `concurrency-check.mjs`: 10 resets simultáneos → 1 éxito, 9 × 400 |
| 5 | Swagger vía nginx: CSS/JS devolvían 404 (la regla regex de estáticos tenía prioridad) | `location ^~ /swagger/` y `^~ /api/` | `curl` a `:4200/swagger/`: index, CSS, JS y `swagger.json` = 200 |
| 6 | CRUD por tabla vs. PDF | `GET /api/attention-types/{id}` (y 201 en su alta); reactivación de tipos de atención eliminados lógicamente; en Postman se añadieron el borrado lógico de contratos y `GET /api/cashes/session`; excepciones documentadas en el README | Comparación automática Swagger ↔ colección: 85/85 endpoints cubiertos; Newman 141 / 191 OK |
| 7 | Credenciales predeterminadas | `DevelopmentCredentials`: fuera de `Development` la API no arranca con las credenciales públicas; compose fija `Development` por defecto; `.env.example` y README documentados | xUnit `Development_credentials_are_rejected_outside_development`; contenedor en `Production` con credenciales de desarrollo → excepción al arrancar; con credenciales propias supera la validación (solo falla el login a SQL, esperado en la prueba) |
| — | Hallado durante la auditoría: el script SQL ejecutado a mano con `sqlcmd` (QUOTED_IDENTIFIER OFF por defecto) dejaba los SP inválidos para tablas con índices filtrados | `SET QUOTED_IDENTIFIER ON` / `ANSI_NULLS ON` al inicio del script | Script ejecutado con `sqlcmd` sin `-I`: los 4 SP quedan con `ExecIsQuotedIdentOn = 1` |

### Ejecución de pruebas tras la auditoría
- Backend xUnit: **65/65** (54 previas + 11 de regresión).
- Frontend: **10/10** pruebas vitest y build de producción sin errores (el código del frontend no cambió durante la auditoría; solo `nginx.conf`).
- Newman: **141 peticiones / 191 aserciones / 0 fallos**.
- Concurrencia real (`Backend/tests/concurrency/concurrency-check.mjs`): **14/14**.
- E2E UI (Chrome): **23/23 pasos, 0 errores de consola**, 3 corridas sobre el stack final. Durante la auditoría el E2E falló de forma
  intermitente: el script seleccionaba opciones antes de que Angular renderizara la pestaña nueva
  (`eventCoalescing` difiere la detección de cambios un frame). Se corrigió el script para esperar al formulario; no era un defecto de la aplicación.
- Docker: `docker compose up -d --build` con la migración `AuditFixes` aplicada; API `Healthy`, web 200.
