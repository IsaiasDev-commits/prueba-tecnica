# Defensa técnica de InternetCash 2.0

Este documento sirve para **entender** el sistema y poder defender cada decisión, no para memorizar respuestas. Cada
afirmación remite al código que la sostiene. Si una pregunta de entrevista no se puede contestar con lo que hay aquí,
la respuesta está en el enlace.

**Cómo leerlo:**

- Los enlaces llevan al archivo y al rango exacto de líneas de la clase o el método citados.
- `node scripts/verify-doc-refs.mjs` comprueba todos los rangos: que el archivo existe, que el identificador citado
  está en la primera línea del rango y, en C# y TypeScript, que el rango cubre el bloque completo. El resultado de la
  última verificación está al final del documento.
- Las decisiones con alternativas están en los ADR (`docs/adr/`). Aquí se resumen en la sección 12.
- Las cifras de rendimiento y pruebas son mediciones reales, con su evidencia en `docs/evidence/`.

## Índice

1. [El sistema en cinco minutos](#1-el-sistema-en-cinco-minutos)
2. [Recorrido completo: de Angular a SQL Server](#2-recorrido-completo-de-angular-a-sql-server)
3. [Funcionalidades](#3-funcionalidades)
4. [Cargas masivas](#4-cargas-masivas)
5. [POO y SOLID en el código real](#5-poo-y-solid-en-el-código-real)
6. [Concurrencia y transacciones](#6-concurrencia-y-transacciones)
7. [Seguridad](#7-seguridad)
8. [Errores, auditoría y observabilidad](#8-errores-auditoría-y-observabilidad)
9. [Frontend](#9-frontend)
10. [Rendimiento](#10-rendimiento)
11. [Pruebas, Docker y CI](#11-pruebas-docker-y-ci)
12. [Decisiones y alternativas descartadas](#12-decisiones-y-alternativas-descartadas)
13. [Limitaciones conocidas](#13-limitaciones-conocidas)
14. [Preguntas de entrevista](#14-preguntas-de-entrevista)

---

## 1. El sistema en cinco minutos

**Qué resuelve.** Un proveedor de internet atiende a sus clientes en agencias con cajas. Hay tres perfiles:

- **Gestor:** genera turnos (`AC0001`, `PS0001`…) y asigna cajeros a las cajas.
- **Cajero:** abre una caja, llama a los turnos y atiende. Contrata servicios, cobra, cambia planes o formas de pago,
  cancela contratos y, al cerrar, hace el arqueo.
- **Administrador:** gestiona usuarios y catálogos, y supervisa con el dashboard, los reportes y la auditoría.

**Forma de la solución.** Un monolito modular: una API .NET 10 en capas Onion, una SPA Angular 21 servida por nginx y
SQL Server 2022, todo en Docker Compose. Sin microservicios ni colas externas: el volumen de una red de cajas cabe en
una instancia, y cada pieza distribuida añadiría fallos parciales que habría que gestionar (ver la sección 12).

```mermaid
flowchart LR
    SPA["Angular 21<br/>features · fachadas · interceptores"] -->|HTTPS| NG[nginx sin privilegios]
    NG -->|/api| API["ASP.NET Core 10<br/>Api → Application → Domain<br/>Infrastructure (adaptadores)"]
    API -->|EF Core + SP| SQL[("SQL Server 2022")]
    API -->|SMTP| MAIL[Correo]
```

Las tres ideas que más conviene saber explicar:

1. **Las reglas viven en el dominio y las garantías en la base de datos.** Un turno sabe pasar de pendiente a «en
   atención» (`Turn.Call`), pero que dos cajeros no abran la misma caja lo garantiza SQL Server con un bloqueo y un
   índice único filtrado. El código de aplicación no puede impedir una carrera entre dos procesos; la base de datos
   sí.
2. **Cada operación de caja es una transacción que bloquea la sesión de caja.** Por eso un cierre de caja nunca deja
   fuera un pago que se estaba registrando (sección 6).
3. **Lo que tarda va a segundo plano y lo que puede repetirse es idempotente.** Las cargas masivas responden 202 y
   se procesan en lotes reanudables. Los pagos aceptan una `Idempotency-Key`, así que un reintento no cobra dos
   veces.

---

## 2. Recorrido completo: de Angular a SQL Server

El ejemplo es **registrar un pago**, la operación con más garantías. Las demás operaciones de caja siguen el mismo
camino.

```mermaid
sequenceDiagram
    autonumber
    participant F as CashOperationsFacade.pay
    participant S as Submission.run
    participant I as AuthInterceptor
    participant N as nginx
    participant C as PaymentsController.Create
    participant A as PaymentAppService.CreateAsync
    participant G as CashOperationGuard.BeginTurnAsync
    participant D as AppDbContext.SaveChangesAsync
    participant Q as SQL Server
    F->>S: paymentsApi.create(body, clave)
    S->>I: POST /api/payments (una sola vez)
    I->>N: Authorization: Bearer (token en memoria)
    N->>C: proxy_pass + X-Forwarded-For
    C->>A: request + Idempotency-Key
    A->>Q: ¿pago con (cajero, clave)? → si existe, 200 con el mismo
    A->>G: turno en atención
    G->>Q: BEGIN TRAN · UPDATE cashsession … OUTPUT (bloqueo)
    A->>Q: se repite la comprobación de la clave dentro del bloqueo
    A->>D: Payment + Attention
    D->>Q: INSERT payments, attention, auditlog
    A->>Q: COMMIT
    C-->>F: 201 Created (o 200 si es un reintento)
```

### Paso a paso

**1. La pantalla.** El componente de operaciones no llama a la API: delega en la fachada.
[`CashOperationsFacade.pay`](../Frontend/src/app/features/cashier/cash-process/cash-operations/cash-operations.facade.ts#L46-L56)
construye el cuerpo y pide una clave a
[`IdempotencyKeys.keyFor`](../Frontend/src/app/shared/utils/idempotency.ts#L13-L20). La clave depende del contenido:

- si el cajero reintenta exactamente el mismo cobro (por ejemplo, tras un corte de red), se reutiliza la clave;
- si cambia cualquier dato, se genera una nueva;
- tras una respuesta correcta, `done()` la descarta.

**2. Un solo envío.** [`Submission.run`](../Frontend/src/app/shared/state/submission.ts#L22-L27) ignora un segundo
`run` mientras hay una operación en curso, y `active()` deshabilita los botones. Esto protege la interfaz, no la API:
la garantía real es la idempotencia del paso 6.

**3. Autenticación.** [`AuthInterceptor`](../Frontend/src/app/core/interceptors/interceptors.ts#L25-L61) añade el
token de acceso, que está en memoria y nunca en `localStorage`. Si la API responde 401, renueva la sesión una vez con
[`AuthService.refresh`](../Frontend/src/app/core/services/auth.service.ts#L72-L86) y reintenta. La renovación se
serializa entre pestañas con Web Locks, porque dos pestañas presentando el mismo token de refresco se interpretarían
como robo (sección 7).

**4. nginx.** `location ^~ /api/` hace `proxy_pass` a `http://api:8080` y añade `X-Forwarded-For`
(`Frontend/nginx.conf`).

**5. Canal de la API.** El orden del middleware importa:

- [`OnTokenValidated`](../Backend/src/InternetCash.Api/Program.cs#L90-L98) comprueba en la base de datos que la
  sesión del token siga activa. Gracias a eso, el cierre de sesión, la desactivación de un usuario o el cambio de su
  rol tienen efecto inmediato aunque el JWT aún no haya caducado.
- El limitador de peticiones va después de autenticar, para poder limitar por usuario
  ([canal de la petición en Program.cs](../Backend/src/InternetCash.Api/Program.cs#L138-L158)).

**6. El controlador** solo traduce HTTP:
[`PaymentsController.Create`](../Backend/src/InternetCash.Api/Controllers/PaymentsController.cs#L41-L52) lee la
cabecera, llama al servicio y responde 201, o 200 si es un reintento.

**7. El caso de uso.** [`PaymentAppService.CreateAsync`](../Backend/src/InternetCash.Application/Services/PaymentAppService.cs#L74-L125)
hace lo siguiente:

- [`NormalizeKey`](../Backend/src/InternetCash.Application/Services/PaymentAppService.cs#L192-L199) valida la clave, y
  [`RequestHash`](../Backend/src/InternetCash.Application/Services/PaymentAppService.cs#L202-L208) calcula el hash del
  contenido.
- [`FindReplayAsync`](../Backend/src/InternetCash.Application/Services/PaymentAppService.cs#L179-L189) busca un pago
  previo con la misma clave del mismo cajero. Si existe con el mismo contenido, lo devuelve. Si existe con otro
  contenido, responde 409 `idempotency_key_reused`.
- Abre la operación de caja (paso 8) y **repite la búsqueda dentro del bloqueo**: dos envíos simultáneos con la misma
  clave pasaron la primera búsqueda, pero solo uno llega primero al bloqueo.
- Valida el importe con el objeto de valor
  [`Money.TryCreatePositive`](../Backend/src/InternetCash.Domain/ValueObjects/Money.cs#L17-L22), que redondea primero y
  valida después, y comprueba que el contrato esté vigente y la forma de pago exista.
- Añade el `Payment` y la `Attention` del turno, y guarda.
- Si dos cajas distintas usan la misma clave a la vez, el índice único `UX_payments_idempotencykey_cashier` deja pasar
  una y la otra recibe 409.

**8. La exclusividad de caja.**
[`CashOperationGuard.BeginTurnAsync`](../Backend/src/InternetCash.Application/Services/CashOperationGuard.cs#L49-L69):

- abre la transacción;
- bloquea la sesión de caja con
  [`StoredProcedures.LockCashSessionAsync`](../Backend/src/InternetCash.Infrastructure/Persistence/StoredProcedures.cs#L40-L51):
  un `UPDATE cashsession SET lastactivity = … OUTPUT … WHERE cash_cashid = … AND user_userid = … AND enddate IS NULL`.
  La misma sentencia verifica que el cajero tiene la caja abierta y toma un bloqueo exclusivo de la fila hasta el
  commit;
- carga el turno ya dentro del bloqueo y exige que lo esté atendiendo el cajero actual
  ([`Turn.EnsureAttendedBy`](../Backend/src/InternetCash.Domain/Entities/Turn.cs#L54-L57)).

Devuelve un [`CashOperation`](../Backend/src/InternetCash.Application/Services/CashOperation.cs#L10-L30) (`IAsyncDisposable`).
Si la operación falla antes del `CommitAsync`, el `await using` deshace la transacción.

**9. Guardado y auditoría.** [`AppDbContext.SaveChangesAsync`](../Backend/src/InternetCash.Infrastructure/Persistence/AppDbContext.cs#L60-L83):

- captura los cambios auditables con [`ChangeAudit.Capture`](../Backend/src/InternetCash.Infrastructure/Persistence/ChangeAudit.cs#L33-L58),
  sin contraseñas ni hashes de token;
- añade los registros `auditlog` en la misma transacción;
- traduce las violaciones de unicidad de SQL Server (2601/2627) a `UniqueConstraintViolationException`, así
  Application no conoce `SqlException`.

Si el pago se guarda, su auditoría también. Si no, ninguno de los dos.

**10. La respuesta.** Si algo lanza una excepción en cualquier punto,
[`AppExceptionHandler.TryHandleAsync`](../Backend/src/InternetCash.Api/Infrastructure/AppExceptionHandler.cs#L35-L75)
la convierte en Problem Details con un `code` estable. En Angular, el interceptor de errores muestra `detail` y
`submission` libera el botón.

**Qué preguntar para comprobar que se entiende:**

- ¿Por qué se busca la clave dos veces? Porque la primera evita bloquear la caja para un reintento obvio, y la segunda,
  dentro del bloqueo, resuelve la carrera.
- ¿Qué pasa si se cae la red justo después del commit? El cliente no recibe la respuesta y reintenta con la misma
  clave. El servidor devuelve 200 con el pago ya registrado: no hay cobro doble.

---

## 3. Funcionalidades

Cada apartado sigue el mismo esquema: qué hace, qué reglas aplica, dónde está y por qué está hecho así.

### 3.1 Inicio de sesión, sesión y recuperación

| Regla | Dónde |
|---|---|
| Sin enumeración de usuarios: sin la contraseña correcta, un usuario inexistente, pendiente o inactivo recibe el mismo 401. Si el usuario no existe, se verifica igualmente contra un hash ficticio para igualar el tiempo | [`AuthAppService.LoginAsync`](../Backend/src/InternetCash.Application/Services/AuthAppService.cs#L39-L122), [`BCryptPasswordHasher.DummyHash`](../Backend/src/InternetCash.Infrastructure/Services/Security/BCryptPasswordHasher.cs#L12-L12) |
| Los intentos de un mismo usuario se serializan con `UPDLOCK, HOLDLOCK` sobre su fila. Así, intentos fallidos simultáneos no esquivan el límite de 3 | [`StoredProcedures.LockUserAsync`](../Backend/src/InternetCash.Infrastructure/Persistence/StoredProcedures.cs#L53-L60) |
| Bloqueo al tercer fallo. Una cuenta bloqueada responde 403 siempre, acierte o no la contraseña, para que no sirva de oráculo | [`User.RegisterFailedLogin`](../Backend/src/InternetCash.Domain/Entities/User.cs#L62-L68) |
| Sesión única: iniciar sesión cierra las anteriores, libera su caja y devuelve sus turnos en atención a la cola | [`SessionTerminator.CloseUserSessionsAsync`](../Backend/src/InternetCash.Application/Services/SessionTerminator.cs#L31-L41) |
| Token de refresco: 256 bits aleatorios guardados como SHA-256, rotados en cada uso. Presentar uno ya usado cierra la sesión (se asume robo) | [`AuthAppService.RefreshAsync`](../Backend/src/InternetCash.Application/Services/AuthAppService.cs#L128-L167), [`IssueRefreshToken`](../Backend/src/InternetCash.Application/Services/AuthAppService.cs#L169-L181) |
| Dos renovaciones simultáneas con el mismo token: el token de concurrencia hace que solo una gane; la otra recibe 401 | Mismo método, `catch (DbUpdateConcurrencyException)` |
| La cookie solo se acepta si `Origin` es un origen permitido (defensa contra CSRF además de `SameSite=Strict`) | [`RefreshCookie.IsAllowedOrigin`](../Backend/src/InternetCash.Api/Infrastructure/RefreshCookie.cs#L33-L37), [`AuthController.Refresh`](../Backend/src/InternetCash.Api/Controllers/AuthController.cs#L49-L63) |
| Cada petición valida la sesión y actualiza `lastactivity` como mucho una vez por minuto, para no escribir en cada petición | [`AuthAppService.ValidateSessionAsync`](../Backend/src/InternetCash.Application/Services/AuthAppService.cs#L212-L227) |
| Recuperación: el controlador solo encola y responde. El token (30 min, de un solo uso, guardado como hash) se genera en segundo plano | [`PasswordResetRequestService.Request`](../Backend/src/InternetCash.Application/Services/PasswordResetRequestService.cs#L15-L21), [`AuthAppService.ForgotPasswordAsync`](../Backend/src/InternetCash.Application/Services/AuthAppService.cs#L229-L264), [`ResetPasswordAsync`](../Backend/src/InternetCash.Application/Services/AuthAppService.cs#L266-L301) |

**Por qué un token corto en memoria más un refresco en cookie** ([ADR 0003](adr/0003-session-tokens.md)):

- En v1, el JWT de 8 horas en `localStorage` era legible por cualquier script inyectado.
- Ahora un XSS no puede leer la cookie (`HttpOnly`), y el token que sí está en memoria caduca en 15 minutos.
- No se usa solo una cookie de sesión porque la API ya era *stateless* con JWT, y cambiar todos los endpoints a
  cookie exigía protección CSRF en cada escritura. Con el diseño actual, la cookie solo viaja a `/api/auth`.

### 3.2 Usuarios

- **Alta y aprobación:** un usuario creado por un gestor queda pendiente hasta que el administrador lo aprueba
  ([`User.Approve`](../Backend/src/InternetCash.Domain/Entities/User.cs#L92-L99) y
  [`User.Reject`](../Backend/src/InternetCash.Domain/Entities/User.cs#L102-L109)).
- **Cambios sensibles:** cambiar el rol o la contraseña, o desactivar al usuario, cierra sus sesiones (lo comprueba
  `AuditRegressionTests`).
- **Política de contraseñas:** 8–30 caracteres, con un número y una mayúscula (`Domain/Rules/UserRules.cs`).
- **Cargas masivas:** los usuarios llegan sin contraseña (marcador `User.NoPassword = "!"`, que nunca coincide con un
  hash BCrypt) y reciben una invitación (sección 4).

### 3.3 Cajas: asignación, apertura exclusiva y arqueo

| Regla | Dónde | Garantía |
|---|---|---|
| Máximo 2 cajeros por caja | [`CashAppService.AssignUserAsync`](../Backend/src/InternetCash.Application/Services/CashAppService.cs#L79-L97) → `sp_assign_user_cash` ([SQL](../Backend/Database/StoredProcedures.sql#L20-L55)) | `UPDLOCK, HOLDLOCK` sobre las asignaciones de la caja antes de contarlas |
| Una sesión abierta por caja y por cajero | [`CashAppService.OpenSessionAsync`](../Backend/src/InternetCash.Application/Services/CashAppService.cs#L114-L138) → `sp_open_cash_session` ([SQL](../Backend/Database/StoredProcedures.sql#L65-L141)) | Bloqueo en el SP más los índices únicos filtrados `UX_cashsession_open_cash` y `UX_cashsession_open_user` (`WHERE enddate IS NULL`) |
| Sesión abandonada (más de 30 min sin actividad): otro cajero puede abrir la caja y los turnos en atención vuelven a la cola | `sp_open_cash_session` (`@staleminutes`) | En la misma transacción que la apertura |
| Fondo inicial: 0 o más, con dos decimales | [`CashSession.ValidateOpeningAmount`](../Backend/src/InternetCash.Domain/Entities/CashSession.cs#L35-L41) | Dominio |
| Cierre con arqueo: el efectivo esperado es el fondo más los pagos en efectivo no anulados de la sesión. Cualquier diferencia exige una observación | [`CashAppService.CloseSessionAsync`](../Backend/src/InternetCash.Application/Services/CashAppService.cs#L144-L166), [`CashSessionAppService.ExpectedCashAsync`](../Backend/src/InternetCash.Application/Services/CashSessionAppService.cs#L78-L81), [`CashSession.CloseWithCount`](../Backend/src/InternetCash.Domain/Entities/CashSession.cs#L47-L65) | El cierre bloquea la sesión **antes** de sumar: un pago en curso termina antes y entra en el arqueo, y no puede registrarse ninguno después del cálculo |

**Detalle defendible del arqueo:** cada pago guarda `cashsession_cashsessionid` (migración `CashCountAndPaymentSession`).
Sumar «los pagos del cajero de hoy» fallaría si cerró y reabrió la caja, o si trabajó en dos cajas. La relación
explícita con la sesión hace el cálculo exacto. Un pago anulado tiene `isdeleted = 1` y el filtro global de EF lo
excluye de la suma.

### 3.4 Turnos

- **Código correlativo:**
  [`TurnAppService.CreateAsync`](../Backend/src/InternetCash.Application/Services/TurnAppService.cs#L73-L97) llama a
  `sp_create_turn` ([SQL](../Backend/Database/StoredProcedures.sql#L151-L196)). El SP calcula
  `MAX(RIGHT(description,4)) + 1` con `UPDLOCK, HOLDLOCK` sobre los turnos del día y tipo: el bloqueo de rango impide
  que dos gestores obtengan el mismo número. El índice único `IX_turn_description_turndate` es la red de seguridad.
  El objeto de valor [`TurnCode`](../Backend/src/InternetCash.Domain/ValueObjects/TurnCode.cs#L8-L45) define el
  formato `XX0000`.
- **Transiciones** en la entidad: [`Turn.Call`](../Backend/src/InternetCash.Domain/Entities/Turn.cs#L37-L43),
  [`Turn.Finish`](../Backend/src/InternetCash.Domain/Entities/Turn.cs#L46-L51) y
  [`Turn.CancelByCashier`](../Backend/src/InternetCash.Domain/Entities/Turn.cs#L60-L67). Pendiente (`PEN`) → en
  atención (`EAT`) → atendido (`ATE`) o anulado (`ANU`).
- **Llamar un turno:** [`TurnAppService.CallAsync`](../Backend/src/InternetCash.Application/Services/TurnAppService.cs#L124-L137)
  bloquea la sesión de caja (dos clics no llaman dos turnos), exige que el cajero no tenga otro turno en atención y
  guarda con `rowversion`. Si el gestor reasignó el turno mientras tanto, el cajero recibe 409.

### 3.5 Clientes

- **Identificación:** el objeto de valor
  [`Identification`](../Backend/src/InternetCash.Domain/ValueObjects/Identification.cs#L6-L31) valida su formato, y
  es única en la base de datos.
- **Búsqueda:** si el término son dígitos, busca por prefijo de identificación. Si es texto, busca en la columna
  calculada y persistida `searchtext` (`UPPER(nombre + apellido + correo)` en `BIN2`). Con el índice de cobertura,
  la búsqueda bajó de 262 a 27,5 ms con 100 000 clientes ([`DATABASE.md`](DATABASE.md#índices)).
- **Historial:** `GET /api/clients/{id}/history` reúne en una sola respuesta los contratos, sus cambios
  (`previouscontractid`), los pagos y las atenciones (`ClientHistoryAppService`).

### 3.6 Contratos

- **Contratación:** [`ContractAppService.CreateAsync`](../Backend/src/InternetCash.Application/Services/ContractAppService.cs#L47-L67),
  dentro de la operación de caja del turno.
- **Cambio de servicio:** [`ContractAppService.ChangeServiceAsync`](../Backend/src/InternetCash.Application/Services/ContractAppService.cs#L73-L98)
  llama a `sp_change_contract_service` ([SQL](../Backend/Database/StoredProcedures.sql#L206-L252)). El contrato
  vigente pasa a `SUS` y se crea uno `REN` con la misma fecha de fin. Va en la misma transacción que la atención y el
  bloqueo de caja, así que no puede quedar un contrato sustituido sin su sustituto.
- **Forma de pago y cancelación:** [`Contract.ChangePaymentMethod`](../Backend/src/InternetCash.Domain/Entities/Contract.cs#L59-L64)
  y [`Contract.Cancel`](../Backend/src/InternetCash.Domain/Entities/Contract.cs#L67-L72), con `rowversion`.

### 3.7 Pagos

- **Idempotencia:** ver la sección 2.
- **Anulación:** [`Payment.Void`](../Backend/src/InternetCash.Domain/Entities/Payment.cs#L38-L50) exige un motivo y
  registra quién y cuándo. Marca `IsDeleted`, así que el pago deja de contar en listados, indicadores y arqueos, pero
  se conserva y queda auditado. Solo el administrador puede anular (`PaymentAppService.VoidAsync`). El `DELETE` de v1
  se eliminó: un registro financiero no se borra sin motivo.
- **Comprobante:** `GET /api/payments/{id}/receipt` genera un PDF con `PdfReceiptRenderer`, un generador PDF mínimo
  propio, sin dependencias. La generación queda auditada (`payment.receipt`).

### 3.8 Reportes

- **Dashboard:** consultas agrupadas en SQL y serie diaria agregada en el servidor. Antes el navegador descargaba
  todos los turnos y pagos (1010 → 109 ms).
- **Ingresos diarios:** por caja, cajero y forma de pago (`ReportAppService`).
- **Exportación CSV y XLSX:** de pagos y turnos por rango, a través del puerto `ITabularWriter`. El CSV neutraliza
  las fórmulas con [`CsvTabularWriter.Quote`](../Backend/src/InternetCash.Infrastructure/Services/Documents/CsvTabularWriter.cs#L56-L59):
  una celda que empieza por `=`, `+`, `-` o `@` lleva un apóstrofo delante. Sin esto, abrir el archivo en Excel
  podría ejecutar una fórmula inyectada en el nombre de un cliente.

### 3.9 Auditoría

- **Dos fuentes:** los cambios de entidades se capturan solos al guardar (`ChangeAudit`), y los eventos (inicio de
  sesión, apertura y cierre de caja, cargas…) se añaden de forma explícita con `AuditLog.Event`.
- **Contexto:** quién, IP y correlación los completa `StampExplicitEvents` con los datos de `IAuditActor`.
- **Solo inserción:** lo garantiza un trigger `INSTEAD OF UPDATE, DELETE` que lanza el error 51000 (trigger
  [`tr_auditlog_append_only`](../Backend/src/InternetCash.Infrastructure/Persistence/Migrations/20261213013641_AddAuditLog.cs#L51-L58)
  en la migración `AddAuditLog`).
  En producción, la API usa un login sin permisos de DDL, así que no puede desactivar el trigger
  ([ADR 0010](adr/0010-deployment-least-privilege-and-recovery.md)).

### 3.10 Menú dinámico

Las tablas `menu` y `rolmenu` definen qué opciones ve cada rol, y `GET /api/menu` devuelve las del rol del usuario. En Angular,
`roleGuard` impide entrar por URL a una ruta de otro rol. Aun así, quien autoriza es siempre la API: el menú es
comodidad, no seguridad (`AuthorizationMatrixTests`).

---

## 4. Cargas masivas

El detalle operativo (formato, límites, configuración y mediciones) está en [`BULK_IMPORTS.md`](BULK_IMPORTS.md).
Aquí se explica el diseño y dónde está cada pieza ([ADR 0006](adr/0006-background-imports.md)).

### 4.1 Problemas de v1 que motivaron el rediseño

1. **Truncamiento silencioso:** se leían 5 000 filas y el resto se ignoraba sin avisar.
2. **Proceso síncrono:** 1 000 usuarios tardaban 105 s, cerca del timeout de 120 s de nginx, por calcular BCrypt en
   cada fila.
3. **Contraseñas en claro** en el archivo de carga.
4. **Una consulta de duplicados por fila**, y un conflicto de unicidad concurrente descartaba el lote entero.
5. **Lector XLSX con el DOM completo** en memoria: +70 MB para 30 000 filas.

### 4.2 Diseño

```mermaid
flowchart TB
    U[POST /api/clients/bulk] --> V["ImportAppService.EnqueueAsync<br/>firma · cabeceras · SHA-256"]
    V -->|mismo archivo y usuario| E[200 con el trabajo existente]
    V --> J[("importjob: Queued")]
    J --> P["ImportJobProcessor<br/>N workers"]
    P -->|"UPDLOCK, READPAST"| R["ImportJobRunner.RunAsync"]
    R --> C{"¿Filas > MaxRows?"}
    C -->|sí| X[Failed, sin crear nada]
    C -->|no| L["Por cada lote de 500:<br/>ProcessBatchAsync (1 transacción)"]
    L --> H["IImportHandler.AddBatchAsync<br/>validar · 1 consulta de duplicados · insertar"]
    H --> L
    L --> D[Completed · se borra el archivo]
```

**Recepción.** [`ImportAppService.EnqueueAsync`](../Backend/src/InternetCash.Application/Imports/ImportAppService.cs#L27-L60):

- [`SpreadsheetReader.Validate`](../Backend/src/InternetCash.Infrastructure/Services/Files/SpreadsheetReader.cs#L23-L37)
  comprueba la firma del contenido (un `.xlsx` debe ser un ZIP, no basta la extensión) y los límites contra bombas
  ZIP;
- el manejador rechaza las cabeceras prohibidas, como una columna `password`;
- [`ImportFileStore.SaveAsync`](../Backend/src/InternetCash.Infrastructure/Imports/ImportFileStore.cs#L26-L53) guarda
  el archivo con un nombre aleatorio y calcula su SHA-256 mientras lo escribe;
- si el mismo usuario ya subió ese contenido, devuelve el trabajo existente: idempotencia por archivo, con el índice
  único `(createdby, kind, filesha256) WHERE status <> 'Failed'`;
- si dos envíos simultáneos chocan en ese índice, el perdedor recibe el trabajo del ganador;
- la respuesta es 202 con el id del trabajo, en 0,04–0,2 s con cualquier tamaño de archivo.

**Reclamo.** [`ImportJobQueue.ClaimNextJobAsync`](../Backend/src/InternetCash.Infrastructure/Imports/ImportJobQueue.cs#L14-L27)
usa un `UPDATE … OUTPUT` sobre `TOP (1) … WITH (UPDLOCK, READPAST, ROWLOCK)`:

- `READPAST` salta las filas que otro worker tiene bloqueadas, así que los workers no se esperan entre sí;
- también reclama los trabajos `Running` cuyo latido es anterior a `StaleAfterSeconds`: los que dejó a medias un
  proceso caído.

[`ImportJobProcessor.WorkAsync`](../Backend/src/InternetCash.Infrastructure/Imports/ImportJobProcessor.cs#L41-L59)
espera una señal (`SemaphoreSlim`) o un sondeo periódico, así que una carga nueva empieza sin esperar al siguiente
sondeo.

**Procesamiento.** [`ImportJobRunner.RunAsync`](../Backend/src/InternetCash.Application/Imports/ImportJobRunner.cs#L30-L105):

1. **Cuenta las filas** la primera vez. Si superan `MaxRows`, el trabajo falla entero: o se procesa el archivo
   completo, o no se procesa nada.
2. **Reanuda:** recorre el archivo en streaming. Las filas ya procesadas (`ProcessedRows`) no se insertan, pero se
   «recuerdan» (`Remember`), para que un duplicado entre una fila ya procesada y una nueva se siga detectando tras un
   reinicio.
3. **Por lote:** [`ProcessBatchAsync`](../Backend/src/InternetCash.Application/Imports/ImportJobRunner.cs#L107-L135)
   abre una transacción que confirma juntas las filas creadas, las rechazadas (`importjoberror`) y el avance
   ([`ImportJob.RecordBatch`](../Backend/src/InternetCash.Domain/Entities/ImportJob.cs#L49-L56)). Es la clave de la
   reanudación: si el proceso cae a mitad de un lote, ese lote no existe y se repite entero; nada se crea dos veces.
4. **Conflicto concurrente:** si otro proceso crea la misma clave entre la consulta de duplicados y el INSERT, se
   repite el lote, que ahora la verá como existente. En v1 se perdían todas las filas válidas.
5. **Errores:** una regla de negocio (archivo vacío, demasiadas filas) hace fallar el trabajo con su motivo. Un error
   inesperado lo devuelve a la cola hasta `MaxAttempts` (3). Un apagado ordenado deja el trabajo `Running`, y se
   retoma por su latido.
6. **Fin:** [`FinishAsync`](../Backend/src/InternetCash.Application/Imports/ImportJobRunner.cs#L137-L148) audita el
   resultado (`import.completed` o `import.failed`) y borra el archivo.

**Polimorfismo.** [`IImportHandler`](../Backend/src/InternetCash.Application/Imports/IImportHandler.cs#L6-L21) separa
el motor (lotes, transacciones, reanudación) de lo propio de cada tipo de archivo:

- [`ClientImportHandler.AddBatchAsync`](../Backend/src/InternetCash.Application/Imports/ClientImportHandler.cs#L26-L60)
  valida con la misma `ClientValidation` que el alta manual y resuelve los duplicados con **una consulta por lote**
  (`ids.Contains`) en lugar de una por fila. También los detecta dentro del archivo con `ImportState.Seen`;
- [`UserImportHandler`](../Backend/src/InternetCash.Application/Imports/UserImportHandler.cs#L15-L90) crea los usuarios
  sin contraseña y una `UserInvitation` por cada uno.

Un tercer tipo de carga sería una clase nueva, sin tocar el motor.

**Invitaciones (D-3).** `InvitationDispatcher` reclama las invitaciones de 20 en 20 y genera el token al enviar (solo
guarda su hash). Si el envío falla, reintenta a 1 min, 5 min, 30 min y 2 h. Cada usuario fija su contraseña al aceptar
la invitación, y es entonces cuando se paga el BCrypt, una vez y fuera del lote. Ese cambio explica que 5 000
usuarios pasaran de 523 s a 2,1 s.

**Auditoría por fila.** Cada fila creada genera su registro `create`, a nombre de quien subió el archivo y con
`correlationId = import-{id}`. Así, la auditoría permite saber qué creó cada carga.

**Limpieza.** `ImportJobProcessor.CleanOrphanFilesAsync` borra los archivos que ningún trabajo referencia (por
ejemplo, tras una caída entre guardar el archivo y crear el trabajo).
[`ExpiredTokenPurger.PurgeFinishedImportsAsync`](../Backend/src/InternetCash.Infrastructure/Services/Security/ExpiredTokenPurger.cs#L35-L48)
borra los trabajos terminados hace más de 90 días, con sus errores.

### 4.3 Resultados medidos

| Carga | v1 | v2 |
|---|---|---|
| Usuarios CSV 5 000 | 523,2 s | 2,07 s |
| Clientes CSV 100 000 (15,9 MB) | Rechazado (5 MB) | 21,5 s |
| Clientes XLSX 30 000 | Truncado a 5 000; memoria +70,8 MB | 5,12 s; memoria +0,4 MB |
| 3 cargas simultáneas de 10 000 | — | 2,6 s, 2,6 s y 4,1 s (2 workers: la tercera espera) |

Las pruebas que lo respaldan son `ImportTests`, `UserImportTests` y `SpreadsheetReaderTests`. Una de ellas es
`A_file_over_the_row_limit_fails_whole_without_creating_any_row`.

---

## 5. POO y SOLID en el código real

| Concepto | Ejemplo | Qué demuestra y qué responder si preguntan |
|---|---|---|
| **Encapsulación** | [`Turn`](../Backend/src/InternetCash.Domain/Entities/Turn.cs#L10-L100): `Call`, `Finish`, `CancelByCashier`, `EnsureAttendedBy` | Las transiciones y sus invariantes están en la entidad, y los servicios no asignan `StatusId`. Las propiedades tienen setters públicos porque EF los necesita; lo que impide asignarlas desde Application es `DomainEncapsulationTests`, que inspecciona el IL ([ADR 0002](adr/0002-domain-behaviour-and-value-objects.md)). Es una limitación aceptada y conviene admitirla |
| **Objetos de valor** | [`Money`](../Backend/src/InternetCash.Domain/ValueObjects/Money.cs#L10-L28) (`readonly record struct`), [`EmailAddress`](../Backend/src/InternetCash.Domain/ValueObjects/EmailAddress.cs#L6-L33), [`Identification`](../Backend/src/InternetCash.Domain/ValueObjects/Identification.cs#L6-L31), [`TurnCode`](../Backend/src/InternetCash.Domain/ValueObjects/TurnCode.cs#L8-L45) | Inmutables, con igualdad por valor y sin estados inválidos: no hay constructor público, solo `TryCreatePositive`. `Money` valida el valor **ya redondeado**, que es el que se guarda: 0,001 no puede convertirse en un pago de 0,00 |
| **Herencia** | [`AppException`](../Backend/src/InternetCash.Domain/Exceptions/AppException.cs#L3-L6) y 8 subclases (`ValidationException`, `ConflictException`, `NotFoundException`…) | El dominio lanza «conflicto» sin saber que en HTTP es un 409. La traducción está en un solo lugar (`AppExceptionHandler.Mappings`) |
| **Polimorfismo** | [`IImportHandler`](../Backend/src/InternetCash.Application/Imports/IImportHandler.cs#L6-L21) con `ClientImportHandler` y `UserImportHandler`; `ITabularWriter` con CSV y XLSX | `ImportJobRunner` procesa cualquier tipo de carga sin `if (kind == …)`: elige el manejador por `Kind` |
| **S: responsabilidad única** | [`CashOperationGuard`](../Backend/src/InternetCash.Application/Services/CashOperationGuard.cs#L14-L85) | Solo garantiza «el cajero tiene la caja abierta y queda bloqueada hasta el commit». Lo reutilizan turnos, contratos, pagos y atenciones, en lugar de que cada servicio repita la comprobación |
| **O: abierto/cerrado** | `IImportHandler`; registrar otra implementación de `ITabularWriter` | Un formato de exportación nuevo es una clase y una línea de registro en [`AddInfrastructure`](../Backend/src/InternetCash.Infrastructure/DependencyInjection.cs#L18-L61), sin tocar `ReportExportAppService` |
| **L: sustitución de Liskov** | `IClock` (`BusinessClock`, y `TestClock` en las pruebas); `IAppTransaction` (`EfTransaction`) | Los servicios funcionan igual con el reloj de pruebas, y por eso se pueden probar reglas que dependen de la hora (sesión abandonada a los 30 min) sin esperar |
| **I: segregación de interfaces** | `Application/Abstractions/`: `IPasswordHasher` (2 miembros), `ITokenService`, `IEmailSender`, `IClock` por separado | Cada servicio recibe solo lo que usa. `AuthAppService` no depende del lector de hojas de cálculo |
| **D: inversión de dependencias** | Los puertos se definen en Application y se implementan en Infrastructure | Application no referencia Infrastructure. Lo comprueba `ArchitectureTests` (NetArchTest), con prueba negativa en `docs/evidence/phase3/` |
| **Composición frente a herencia** | `CashOperation` envuelve una `IAppTransaction` | La operación de caja *tiene* una transacción, no *es* una transacción. Expone solo `CommitAsync` y `DisposeAsync` |

**Contraejemplo honesto, por si se pregunta qué no es SOLID:** `IAppDbContext` expone `DbSet<T>`, así que Application
depende de EF Core como librería de consultas. Se decidió así a propósito
([ADR 0001](adr/0001-persistence-ports.md)): un repositorio genérico por entidad duplicaría LINQ, impediría
proyecciones eficientes y no aislaría nada real. Lo que sí se aisló son los detalles de SQL Server (`SqlException`,
`DatabaseFacade`), detrás de `UniqueConstraintViolationException` e `IAppTransaction`.

---

## 6. Concurrencia y transacciones

| Regla de negocio | Mecanismo | Por qué así | Prueba |
|---|---|---|---|
| Una sola sesión abierta por caja | `sp_open_cash_session` con bloqueo + índice único filtrado | El índice garantiza la regla aunque haya un fallo de lógica; el bloqueo da un mensaje claro en vez de un error de duplicado | `ConcurrencyTests.Two_cashiers_opening_the_same_cash_concurrently_get_a_single_session`, `concurrency-check.mjs` |
| Máximo 2 cajeros por caja | `UPDLOCK, HOLDLOCK` en `sp_assign_user_cash` | Contar y luego insertar es una carrera clásica: `HOLDLOCK` bloquea también el rango, así que nadie inserta entre medias | Batería de endpoints: 5 asignaciones simultáneas → 2 éxitos y 3 × 409 |
| Código de turno sin duplicados | Bloqueo de rango en `sp_create_turn` + índice único | Ídem | Batería de endpoints: 20 turnos simultáneos de dos gestores → 20 códigos únicos |
| Operaciones de caja serializadas y cierre consistente | `UPDATE cashsession … OUTPUT` al empezar cada operación | Verificar y bloquear en la misma sentencia evita la ventana entre «compruebo que está abierta» y «opero» | `ConcurrencyTests.Operations_racing_a_logout_never_land_after_the_cash_is_closed`, `CashCountTests.Payments_racing_the_close_are_either_counted_or_rejected` |
| Pago no duplicado | `Idempotency-Key` + comprobación dentro del bloqueo + índice único filtrado | Tres capas: la rápida, la correcta y la red de seguridad | `PaymentIdempotencyTests` (8 envíos simultáneos → 1 pago) |
| Turno o contrato modificado por otro | `rowversion` (concurrencia optimista) → 409 | Las colisiones son raras: bloquear siempre sería caro y lento | `RowVersionConflictTests`: dos contextos leen el mismo turno o contrato, el primero guarda y el segundo recibe `DbUpdateConcurrencyException` sin pisar el cambio. Las operaciones de caja ya se serializan con el bloqueo de sesión; `rowversion` cubre al gestor o administrador, que operan sin él |
| Contador de intentos de inicio de sesión | `UPDLOCK, HOLDLOCK` sobre la fila del usuario | Sin él, varios intentos simultáneos leerían todos `failedattempts = 0` | Batería de endpoints: 8 contraseñas erróneas simultáneas → exactamente 3 fallos contados, 2 × 401 y 6 × 403 |
| Rotación del token de refresco | Token de concurrencia en `RefreshToken` | Solo una de dos renovaciones simultáneas obtiene el siguiente token | `RefreshTokenTests` |
| Interbloqueo | **Sin reintento automático**: 503 `transient_failure` con `Retry-After: 1` | Reintentar en el servidor una petición con validaciones previas no es seguro en general. El cliente puede reintentar sin riesgo: lecturas, o pagos con clave | `DeadlockTests` provoca un 1205 real |

**RCSI.** `READ_COMMITTED_SNAPSHOT` está activo: las lecturas no esperan a las escrituras. La corrección no depende de
él, porque las reglas usan bloqueos explícitos. Con RCSI desactivado seguirían siendo correctas, solo que con más
esperas.

**Medición.** Con unos 5 250 ciclos de caja concurrentes hubo 0 interbloqueos (sesión `system_health`) y 0 respuestas
5xx. Con 12 cajeros, el p50 sube a 484 ms porque la API satura sus 2 CPU, no por esperas de bloqueo
([`PERFORMANCE.md`](PERFORMANCE.md)).

---

## 7. Seguridad

El inventario completo está en [`SECURITY.md`](SECURITY.md). Lo esencial para defender:

- **Contraseñas:** BCrypt con factor 11 ([`BCryptPasswordHasher.Verify`](../Backend/src/InternetCash.Infrastructure/Services/Security/BCryptPasswordHasher.cs#L14-L31)).
- **Límites de peticiones:** [`AddAppRateLimiting`](../Backend/src/InternetCash.Api/Infrastructure/RateLimitPolicies.cs#L17-L29)
  aplica 10/min por IP al inicio de sesión, 5/15 min a la recuperación, 60/min al refresco y 5/min por usuario a las
  cargas masivas. El límite por IP impide que alguien bloquee cuentas ajenas en masa probando contraseñas.
- **IP real:** [`AddTrustedForwardedHeaders`](../Backend/src/InternetCash.Api/Infrastructure/ForwardedHeadersSetup.cs#L21-L43)
  solo acepta `X-Forwarded-For` de redes conocidas, con `ForwardLimit` configurable. Si aceptara cualquier cabecera,
  un atacante evitaría el límite inventando IPs. Si no aceptara ninguna, todos los clientes compartirían la IP del
  proxy y el mismo límite (defecto encontrado en la fase 10).
- **Credenciales de desarrollo:** [`DevelopmentCredentials.EnsureNotUsedOutsideDevelopment`](../Backend/src/InternetCash.Api/Infrastructure/DevelopmentCredentials.cs#L18-L27)
  hace que la API no arranque fuera de Development con las credenciales públicas del repositorio.
- **Mínimo privilegio:** contenedores sin root ni capacidades y con sistema de archivos de solo lectura. La API usa un
  login sin DDL ([`DEPLOYMENT.md`](DEPLOYMENT.md)).
- **Errores sin filtraciones:** una excepción inesperada devuelve un 500 genérico. El detalle queda en el log con el
  id de correlación.
- **CSP:** nginx sirve la página con `script-src 'self'` y sin orígenes externos. Hubo que renunciar al CSS crítico en
  línea, que costó +1,8 s de primera pintura en red lenta con el LCP igual ([`PERFORMANCE.md`](PERFORMANCE.md#csp-y-css-crítico)).
- **Tokens fuera de los logs:** el enlace de recuperación e invitación lleva el token en el fragmento (`#token=`), que
  el navegador no envía al servidor.

**Riesgos aceptados**, y por qué:

- la CSP admite estilos en línea (`style-src 'unsafe-inline'`), porque Angular inserta así los de cada componente;
- 18 avisos de `npm audit` en herramientas de desarrollo, que no llegan al bundle publicado;
- la idempotencia es opcional para los clientes de la API, porque hacerla obligatoria es un cambio incompatible.

---

## 8. Errores, auditoría y observabilidad

- **Contrato de error** ([ADR 0005](adr/0005-error-contract.md)): Problem Details (RFC 9457) con `code` estable
  (`validation_failed`, `conflict`, `idempotency_key_reused`, `transient_failure`…), `detail` legible, `errors` por
  campo y `correlationId`. El frontend decide por `code`, no por el texto.
- **Correlación:** `X-Correlation-Id` llega en la petición o se genera, y está en la respuesta, en cada línea de log
  y en cada registro de auditoría. Un usuario que reporta un error con su id permite encontrar el log exacto.
- **Logs:** JSON en producción y sin direcciones de correo: cada envío se identifica por su asunto o el id de la
  invitación (`EmailLogPrivacyTests`).
- **Salud:** `/health/live` comprueba el proceso y `/health/ready` la base de datos. Las imágenes Docker usan
  `/health/live` en su `HEALTHCHECK`.

---

## 9. Frontend

| Pieza | Qué hace | Dónde |
|---|---|---|
| Fachada de caja | Estado de la pantalla de caja (sesión, cola, cliente, contratos). Se provee **en el componente** (`providers: [CashDeskFacade]`), así que cada visita tiene su estado y todo se limpia al salir | [`CashDeskFacade`](../Frontend/src/app/features/cashier/cash-process/cash-desk.facade.ts#L31-L234) |
| Fachada de operaciones | Contratar, cobrar, cambiar o cancelar, con la clave de idempotencia ligada al cliente atendido | [`CashOperationsFacade`](../Frontend/src/app/features/cashier/cash-process/cash-operations/cash-operations.facade.ts#L22-L101) |
| Estado de carga | `Loadable`: estados de carga, error con reintento y vacío; conserva los datos si falla una recarga | [`Loadable`](../Frontend/src/app/shared/state/loadable.ts#L26-L81) |
| Paginación en el servidor | `serverPage()` para los listados. `allPages()` carga listas acotadas y falla en vez de truncar | [`ServerPage`](../Frontend/src/app/shared/state/server-page.ts#L22-L49), [`allPages`](../Frontend/src/app/shared/state/server-page.ts#L62-L70) |
| Operaciones | `submission()`: una a la vez, con el error manejado y ligada al ciclo de vida | [`Submission`](../Frontend/src/app/shared/state/submission.ts#L12-L28) |
| Progreso de cargas | Sondeo cada segundo con `timer` + `switchMap` + `takeWhile`, cancelado al destruir el componente | [`BulkUploadComponent.follow`](../Frontend/src/app/shared/components/bulk-upload/bulk-upload.component.ts#L111-L128) |

**Por qué fachadas y no NgRx** ([ADR 0008](adr/0008-standalone-facades-and-ui-state.md)): el estado de caja pertenece
a una pantalla y a una visita. Un almacén global obligaría a limpiarlo a mano al salir y añadiría dependencias, sin
nada que compartir entre pantallas.

**Reglas automáticas** (`npm run check:arch`): ningún componente de más de 250 líneas, ningún `any`, ningún
NgModule, y ningún `subscribe` sin manejo de error ni `takeUntilDestroyed`. En la fase 7, el componente mayor pasó de
346 a 173 líneas, y los `subscribe` directos de 52 a 14.

---

## 10. Rendimiento

Todas las cifras están medidas, antes y después, sobre la misma base de datos ([`PERFORMANCE.md`](PERFORMANCE.md)):

- **Listados:** de 0,6–1,4 s a 9–17 ms, y de 31–80 MB a menos de 10 KB por respuesta. La causa es la paginación en el
  servidor: v1 devolvía la tabla entera.
- **Búsqueda:** el caso que mejor demuestra el método es la búsqueda por nombre.
  1. Paginar sin índice **empeoró** el tiempo de 262 a 475 ms, porque el total y el orden recorrían la tabla.
  2. La columna calculada lo bajó a 108 ms.
  3. El índice de cobertura lo dejó en 27,5 ms, una vez que el plan de ejecución mostró la búsqueda de clave por fila.

  Moraleja: optimizar a ciegas puede empeorar. Por eso se mide cada paso.
- **No optimizado:** `GET /api/cashes` y `GET /api/auth/me` medían 1,4–1,6 ms.
- **Cambios sin medir por separado:** el efecto de `AsNoTracking` y de las proyecciones no se aisló del de la
  paginación, y por eso no se le atribuye ninguna mejora concreta.

---

## 11. Pruebas, Docker y CI

| Nivel | Cantidad (última ejecución, 2026-12-26) | Qué aporta |
|---|---|---|
| Unitarias | 172 | Dominio, servicios con `TestClock`, reglas de arquitectura (NetArchTest y la regla sobre el IL) |
| Integración | 112, sobre SQL Server 2022 real (Testcontainers) | Lo que una base de datos en memoria no puede probar: SP, índices filtrados, triggers, bloqueos, interbloqueos reales, límites de peticiones, la API completa con `WebApplicationFactory` |
| Vitest | 122 | Componentes, fachadas, estado, interceptores |
| E2E Playwright | 53, los 3 perfiles | El administrador crea usuarios desde la interfaz, el gestor los asigna y el cajero opera con ellos. Sin datos sembrados ni reintentos |
| Newman | 190 peticiones / 277 aserciones | Contrato de la API |
| Batería de endpoints | 1104 verificaciones / 100 endpoints | Roles, validaciones y casos límite de cada endpoint; 0 respuestas 5xx |
| Concurrencia sobre el stack | 14 | Las reglas de la sección 6 sobre el despliegue real |

Todo se ejecuta con `node scripts/test-all.mjs backend frontend stack`: 15 pasos en 12 min 41 s, con un stack creado
desde cero y destruido al terminar (`docs/evidence/phase10/test-all-output.txt`).

**Docker:** imágenes con versión exacta, usuarios sin privilegios y sistema de archivos de solo lectura. En producción
hay dos tareas de un solo uso: `dbinit` crea los logins y `migrate` aplica las migraciones con el login migrador. La
API arranca después, con un login sin DDL. **Respaldos:** completo diario y del registro cada 15 min, con
verificación de checksum y restauración probada ([`DEPLOYMENT.md`](DEPLOYMENT.md)).

**CI:** GitHub Actions con build, formato, pruebas, CodeQL, revisión de dependencias y Dependabot, y las acciones
fijadas por SHA. Está validado con `actionlint` y cada paso se ejecutó en local, pero **no se ha ejecutado en
GitHub**: requiere publicar el repositorio.

---

## 12. Decisiones y alternativas descartadas

| Decisión | Elegida | Descartadas y por qué | ADR |
|---|---|---|---|
| Arquitectura general | Monolito modular Onion | **Microservicios:** sin necesidad de escalar partes por separado, y con transacciones distribuidas donde hoy hay una transacción local (cobro + atención + auditoría). **Capas sin Onion:** el dominio acabaría dependiendo de EF | Plan §3 |
| Acceso a datos | `IAppDbContext` con `DbSet` + puertos para lo específico de SQL Server | **Repositorio genérico por entidad:** duplica LINQ y empeora las proyecciones. **Dapper:** se perderían el seguimiento de cambios que alimenta la auditoría y las migraciones | 0001 |
| Reglas de negocio | Métodos en las entidades + objetos de valor | **Servicios anémicos (v1):** las mismas transiciones repetidas y sin proteger. **Setters privados:** chocan con EF y la serialización; se usa una regla sobre el IL | 0002 |
| Sesión | JWT de 15 min en memoria + refresco rotatorio en cookie `HttpOnly` | **JWT largo en `localStorage`:** robable por XSS. **Solo cookie de sesión:** CSRF en todas las escrituras | 0003 |
| Auditoría | Tabla de solo inserción en la misma transacción, con trigger | **Temporal tables:** guardan versiones de filas, pero no quién hizo el cambio ni los eventos que no son cambios de fila (inicio de sesión, procedimientos). **Escritura asíncrona en cola:** si la aplicación cae entre el cambio y la auditoría, el cambio queda sin registrar. **`SaveChangesInterceptor`:** el mismo resultado con más indirección | 0004 |
| Errores | Problem Details con `code` estable | **Formato propio (v1):** sin estándar ni códigos para el cliente | 0005 |
| Trabajos en segundo plano | `BackgroundService` + cola en una tabla SQL (`UPDLOCK, READPAST`) | **Hangfire:** unas 10 tablas y un panel para un solo tipo de trabajo. **RabbitMQ o Kafka:** infraestructura nueva sin necesidad demostrada | 0006 |
| Contraseñas en cargas | Invitación por correo | **Columna `password` cifrada:** sigue habiendo contraseñas en claro en el archivo del usuario y BCrypt por fila | 0006 |
| Paginación | `{items, page, pageSize, totalCount}` con offset | **Cursor:** las pantallas necesitan el total y saltar a una página; el volumen no lo exige | 0007 |
| Interbloqueos | 503 + `Retry-After`, sin reintento en el servidor | **Reintento automático:** inseguro en operaciones con validaciones previas; medido, 0 interbloqueos | 0007 |
| Frontend | Standalone + fachadas por pantalla + `check:arch` | **NgModules:** obsoletos en Angular 21. **NgRx:** estado global para estado de una pantalla. **ESLint solo para una regla:** más coste que un script | 0008 |
| Comprobante PDF | Generador mínimo propio | **QuestPDF:** licencia comunitaria con límite de facturación y binarios nativos (SkiaSharp) para una página de texto. **ClosedXML para exportar:** guarda el libro completo en memoria | 0009 |
| Despliegue | Compose con un perfil de producción, logins separados y scripts de respaldo | **Kubernetes:** desproporcionado para una instancia. **La API con `db_owner`:** podría desactivar el trigger de auditoría | 0010 |

---

## 13. Limitaciones conocidas

No se presentan como resueltas:

1. **Una sola instancia:** los límites de peticiones y las colas de correo y recuperación están en memoria. Para
   escalar en horizontal habría que moverlos a un almacén compartido o a la cola SQL.
2. **Application usa EF Core** como librería de consultas (sección 5, ADR 0001).
3. **Setters públicos en las entidades:** los protege una prueba, no el compilador.
4. **Idempotencia de pagos opcional** para los clientes de la API.
5. **CSP con estilos en línea**, 18 avisos de `npm audit` en herramientas de desarrollo y certificado de SQL Server
   sin validar dentro de la red Docker del servidor (`DEPLOYMENT.md`, «TLS»).
6. **CI no ejecutado en GitHub**, y proxy TLS documentado pero no probado con un certificado real.
7. **Mediciones** de una repetición en un solo equipo, sin nginx ni latencia de red: valen para órdenes de magnitud.
8. **E2E solo en Chrome** de escritorio con viewports emulados. Las pantallas de la fase 8 no tienen medición
   Lighthouse.
9. **`auditlog` sin retención:** archivarla es una decisión legal y de negocio.
10. **CSV con solo la cabecera:** se acepta con 202 y el trabajo termina `Failed` con su motivo, en lugar de
    rechazarse en la recepción.

---

## 14. Preguntas de entrevista

Las respuestas explican el razonamiento. Si se entiende el porqué, la formulación exacta da igual.

### Junior

**1. ¿Qué es la arquitectura Onion y cómo se nota en este proyecto?**
Las dependencias apuntan hacia el dominio: Domain no conoce a nadie, Application conoce Domain, e Infrastructure y
Api conocen Application. En el código, `PaymentAppService` usa `IAppDbContext` e `IClock`, que son interfaces de
Application, y no `SqlConnection`. Cambiar SMTP por otro proveedor de correo solo toca Infrastructure.
`ArchitectureTests` hace fallar el build si alguien rompe la regla.

**2. ¿Qué diferencia hay entre una entidad y un objeto de valor?**
Una entidad tiene identidad que persiste aunque cambien sus datos: el turno 42 sigue siendo el 42 al pasar a
atendido. Un objeto de valor se define solo por su valor y es inmutable: dos `Money` de 20,00 son intercambiables.
`Money` existe para que no haya importes negativos ni con tres decimales en ningún sitio, porque solo se puede crear
con `TryCreatePositive`.

**3. ¿Por qué no se guardan las contraseñas en texto plano ni con SHA-256?**
SHA-256 es rápido, y eso es malo para contraseñas: un atacante con la base de datos prueba miles de millones por
segundo. BCrypt es lento a propósito (factor 11, unos 100 ms) e incluye una sal por usuario. Los tokens de refresco sí
se guardan con SHA-256, porque son 256 bits aleatorios: no hay diccionario que probar.

**4. ¿Qué hace `[Authorize(Roles = …)]` y por qué no basta con ocultar el menú?**
Hace que ASP.NET Core rechace la petición con 403 si el rol del token no está en la lista. Ocultar una opción en
Angular no impide llamar a la API con curl. `AuthorizationMatrixTests` prueba cada endpoint con cada rol.

**5. ¿Qué es una transacción y dónde se ve aquí?**
Es un conjunto de cambios que se aplica entero o no se aplica. Al cobrar, el pago, la atención del turno y la
auditoría van en una transacción: no puede quedar un pago sin auditar ni una atención sin pago (`CashOperation` +
`CommitAsync`).

**6. ¿Por qué la API devuelve 409 en algunos casos y 400 en otros?**
400 significa «tu petición es inválida» (un importe negativo): no tiene sentido repetirla. 409 significa «es válida,
pero choca con el estado actual» (otro cajero modificó el turno): tiene sentido recargar y reintentar. El `code` del
cuerpo precisa el caso.

**7. ¿Qué es la paginación en el servidor y por qué hizo falta?**
La API devuelve una página (20 registros) y el total, en lugar de la tabla entera. En v1, `GET /api/payments`
devolvía 80 MB con 300 000 pagos y tardaba 1,4 s; ahora devuelve 6 KB en 17 ms.

**8. ¿Para qué sirve un índice único filtrado?**
Garantiza la unicidad solo en un subconjunto de filas. `UX_cashsession_open_cash` impide dos sesiones con
`enddate IS NULL` para la misma caja, pero permite cualquier número de sesiones cerradas.

**9. ¿Qué es un interceptor HTTP en Angular?**
Es código que procesa todas las peticiones y respuestas. Aquí hay cuatro: uno añade el token y renueva la sesión si
llega un 401, otro muestra el indicador de carga, otro convierte los errores en avisos y otro marca como UTC las fechas
de la API.

**10. ¿Por qué hay pruebas con SQL Server real y no con una base de datos en memoria?**
Porque lo que más importa probar está en la base de datos: procedimientos almacenados, índices filtrados, el trigger
de auditoría, bloqueos e interbloqueos. Una base de datos en memoria no tiene nada de eso y daría falsos positivos.

### Semi Senior

**11. ¿Cómo se evita que un pago se registre dos veces?**
Con tres capas:

- la interfaz no envía dos veces (`Submission`);
- el servidor reconoce los reintentos con `Idempotency-Key`, buscando antes y dentro del bloqueo de caja;
- el índice único `(cajero, clave)` impide el duplicado aunque todo lo anterior falle.

Un reintento idéntico recibe 200 con el pago original. Si la misma clave llega con otro contenido, es 409 (el cliente
reutilizó la clave por error).

**12. ¿Por qué se bloquea la sesión de caja con un `UPDATE` y no con un `SELECT`?**
Porque el `UPDATE … WHERE enddate IS NULL` comprueba y bloquea en una sola sentencia: si la caja se cerró, no
actualiza ninguna fila y la operación termina con 409. Con un `SELECT` seguido de la operación habría una ventana para
que otro proceso cerrara la caja entre medias. Además, actualiza `lastactivity`, que sirve para detectar sesiones
abandonadas.

**13. ¿Cómo garantiza el arqueo que no se escape ningún pago?**
El cierre bloquea la sesión de caja **antes** de sumar. Un pago en curso ya tiene ese bloqueo, así que el cierre
espera a que termine, y ese pago entra en la suma. Un pago posterior encuentra la sesión cerrada y falla. Además, los
pagos se relacionan con su sesión (`cashsession_cashsessionid`) y no con «el cajero y el día», que fallaría si reabre
la caja o trabaja en dos.

**14. ¿Por qué las cargas masivas responden 202 y no 200?**
Porque procesar 100 000 filas tarda 20 s o más, y una petición HTTP no debe esperar eso: nginx corta a los 120 s y el
usuario no sabe qué pasa. 202 significa «aceptado, se procesará». La respuesta trae el id del trabajo para seguir el
progreso. El trabajo persiste en SQL, así que sobrevive a un reinicio.

**15. ¿Cómo se reanuda una carga tras un reinicio sin duplicar filas?**
Cada lote confirma en una misma transacción sus filas, sus errores y el contador `ProcessedRows`. Tras un reinicio,
el runner salta las filas ya contadas (recordando sus claves para detectar duplicados) y sigue. Si el proceso cayó a
mitad de un lote, ese lote no se confirmó, así que se repite entero.

**16. ¿Qué hace `UPDLOCK, READPAST` en la cola de cargas?**
`UPDLOCK` bloquea la fila elegida para que otro worker no la tome. `READPAST` hace que los demás workers salten las
filas bloqueadas en lugar de esperar. El resultado es una cola de trabajos sobre una tabla, sin broker, donde cada
trabajo lo toma un solo worker.

**17. ¿Por qué el token de acceso dura 15 minutos y cómo se renueva sin que el usuario lo note?**
Si se filtra, sirve poco tiempo. Cuando caduca, la API responde 401, el interceptor llama a `/api/auth/refresh` (la
cookie `HttpOnly` viaja sola), obtiene un token nuevo y repite la petición original. El usuario no ve nada. Si la
renovación falla, la sesión terminó y se le lleva al inicio de sesión.

**18. ¿Qué pasa si alguien roba un token de refresco?**
Los tokens rotan: cada uso consume el actual y emite otro. Si el atacante usa el token robado, el usuario legítimo
presentará después uno ya usado. Al revés pasa lo mismo. En cuanto aparece un token usado, se cierra la sesión entera
y queda auditado (`auth.refresh_token_reused`). Para que las pestañas del propio usuario no disparen esto, la
renovación se serializa con Web Locks.

**19. ¿Por qué el límite de inicios de sesión es por IP y no por usuario?**
Si fuera por usuario, cualquiera podría bloquear la cuenta de otra persona con intentos fallidos a propósito. Por IP
se frena al atacante sin afectar a la víctima. El bloqueo por usuario (3 intentos) existe aparte, como regla de
negocio. Para que «por IP» funcione detrás de un proxy, hay que leer bien `X-Forwarded-For`, y solo de proxies
conocidos.

**20. ¿Cómo se audita una carga masiva si no hay una petición HTTP en el proceso?**
`IAuditActor` normalmente lee el usuario y la IP de la petición. En segundo plano, el runner fija `ActorOverride` con
quien subió el archivo y la correlación `import-{id}`. Así, cada fila creada aparece en la auditoría a nombre de esa
persona, y se puede filtrar todo lo que creó una carga.

### Senior

**21. ¿Por qué un monolito y no microservicios?**
Las operaciones críticas (cobro + atención + auditoría + bloqueo de caja) son una transacción local. Repartidas en
servicios necesitarían sagas o un outbox, con estados intermedios visibles y compensaciones. El volumen es el de una
red de cajas: cabe en una instancia, y no hay partes que escalar por separado. La modularidad está dentro: capas,
puertos y un servicio por módulo. Si un módulo necesitara separarse (por ejemplo, las cargas), la cola SQL y el
puerto `IImportJobQueue` ya marcan el corte.

**22. ¿Qué límites tiene la cola en SQL frente a un broker, y cuándo cambiarías?**
Sondeo en lugar de entrega inmediata (mitigado con señales en el proceso), carga extra en la base de datos y sin
reparto entre servicios. A cambio: persistencia transaccional con los mismos datos (encolar y auditar en la misma
transacción), cero infraestructura nueva y semántica de un solo consumidor con `READPAST`. Cambiaría con varios
consumidores en procesos distintos, miles de mensajes por segundo o integración con otros sistemas. Entonces, outbox
y un broker.

**23. ¿Cómo escalarías la API a varias instancias? ¿Qué se rompería?**
Hay tres cosas en memoria:

- los límites de peticiones: cada instancia contaría por su lado;
- las colas de correo y de recuperación: se pierden si la instancia cae;
- la clave de Data Protection, que hoy no protege datos persistentes.

La solución sería Redis para los límites (o limitar en el proxy), mover el correo a la cola SQL que ya usan las
invitaciones y compartir las claves. La cola de cargas ya funciona con varias instancias gracias a
`UPDLOCK, READPAST`. Los bloqueos de caja están en SQL, así que siguen siendo correctos.

**24. ¿Por qué no reintentar automáticamente en el servidor ante un interbloqueo?**
Porque la petición incluye validaciones previas y lecturas fuera de la transacción final. Reintentarla a ciegas puede
operar sobre un estado que ya cambió. SQL Server deshace la transacción de la víctima entera, así que el cliente
puede reintentar con seguridad: las lecturas son inocuas y los pagos llevan clave. Además, se midió: 0 interbloqueos
en unos 5 250 ciclos. Un reintento sería complejidad para un caso que no ocurre en la carga real.

**25. Application depende de EF Core. ¿No rompe eso la arquitectura limpia?**
Es una concesión explícita (ADR 0001). `DbSet` ya es un repositorio con unidad de trabajo, y envolverlo duplicaría
LINQ y perdería las proyecciones y la composición de consultas. Lo que sí se aisló es lo que acopla a SQL Server: los
errores (`UniqueConstraintViolationException`), las transacciones (`IAppTransaction`) y los procedimientos
(`IStoredProcedures`). El coste aceptado es que cambiar de ORM tocaría Application, algo improbable en este contexto.

**26. ¿Cómo demostrarías que la auditoría no se puede manipular?**
Hay tres niveles:

- se escribe en la misma transacción que el cambio (`AuditTrailTests`, con una prueba negativa de atomicidad);
- un trigger rechaza `UPDATE` y `DELETE` (error 51000);
- la API en producción usa un login sin DDL, que no puede desactivar el trigger (probado: Msg 1088).

Lo que no cubre: un `sysadmin` sí puede. Para eso harían falta copias a un almacenamiento WORM o firmar los registros.
Es el siguiente nivel, no implementado.

**27. ¿Qué harías si la tabla `auditlog` crece a cientos de millones de filas?**
Primero, medir qué consultas se usan: hay índices por fecha, por actor y por entidad. Después, particionar por fecha
(la función de partición permite archivar meses enteros con `SWITCH`) y definir con negocio y legal un periodo de
conservación en línea y un archivo histórico. No se implementó retención porque es una decisión legal, no técnica.

**28. ¿Cómo validaste que las optimizaciones mejoraban y no empeoraban?**
Con la misma base de 100 000 clientes y 300 000 pagos y k6 con la misma carga, antes y después de cada cambio, en un
contenedor con CPU y memoria limitadas. El caso de la búsqueda muestra que hacía falta: paginar sin índice empeoró de
262 a 475 ms. Las limitaciones también están documentadas: una repetición, un equipo y sin red.

**29. ¿Qué riesgos tiene la estrategia de despliegue y cómo los mitigas?**
Es una sola instancia con unos segundos de corte en cada actualización, SQL Server en el mismo servidor y las
imágenes construidas en el servidor. Las mitigaciones son:

- `migrate` se ejecuta antes que la nueva API, y si falla, la API no arranca;
- respaldo previo a cada actualización;
- vuelta atrás por etiqueta, o restaurando el respaldo si hubo migraciones (las migraciones `Down` no se usan porque
  no están probadas);
- respaldo del registro cada 15 min (RPO de unos 15 min) y restauración probada con `CHECKDB`.

Los siguientes pasos serían un registro de imágenes firmado, SQL Server gestionado y despliegue azul-verde.

**30. Si tuvieras que hacer obligatoria la `Idempotency-Key`, ¿cómo lo harías sin romper a los clientes?**
Es un cambio incompatible, así que iría en fases:

1. Medir cuántos clientes la envían (log o métrica por cliente).
2. Anunciar el cambio con una fecha. Mientras tanto, añadir una cabecera de aviso (`Deprecation`) a las respuestas
   sin clave.
3. Rechazar con 428 Precondition Required pasada la fecha, o versionar el endpoint.

El frontend ya la envía siempre, así que el riesgo está en las integraciones de terceros.

---

## Verificación de las referencias

```bash
node scripts/verify-doc-refs.mjs docs/TECHNICAL_DEFENSE.md
```

Última ejecución: ver `docs/evidence/phase11/verify-doc-refs.txt`.
