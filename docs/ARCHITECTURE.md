# Arquitectura

> Estado al cierre de la fase 10 de `docs/REFACTOR_PLAN.md`. Las decisiones y sus alternativas están en
> [`docs/adr/`](adr/). Las rutas de código de este documento son relativas a `Backend/src/` o `Frontend/src/app/`.

InternetCash es un **monolito modular** con un backend .NET 10 en capas Onion, un frontend Angular 21 con componentes
standalone y SQL Server 2022. No usa microservicios, colas externas ni Kubernetes: el volumen de una red de cajas de
un proveedor de internet no lo justifica, y cada pieza añadida sería otro punto de fallo (`REFACTOR_PLAN.md` §3).

## Vista de sistema

```mermaid
flowchart LR
    subgraph Browser["Navegador"]
        SPA["Angular 21 (standalone)<br/>features · fachadas · interceptores"]
    end
    subgraph Web["web: nginx sin privilegios"]
        ST[SPA estática] --- RP["Proxy /api"]
    end
    subgraph Api["api: ASP.NET Core 10"]
        HTTP[Controladores] --> APP[Servicios de aplicación]
        APP --> DOM[Dominio]
        BG["Servicios en segundo plano<br/>cargas · invitaciones · correo · recuperación · limpieza"] --> APP
    end
    SQL[("SQL Server 2022<br/>tablas · SP · trigger de auditoría")]
    SMTP[Servidor SMTP]
    SPA -- "HTTPS (proxy TLS)" --> Web
    RP --> HTTP
    APP -- "EF Core 10 / SP" --> SQL
    BG -- SMTP --> SMTP
```

## Backend: capas y dependencias

```mermaid
flowchart LR
    Api["InternetCash.Api<br/>controladores, Program, manejador de errores,<br/>rate limiting, correlación, salud"] --> Infrastructure
    Api --> Application
    Infrastructure["InternetCash.Infrastructure<br/>EF Core + SQL Server, SP, JWT, BCrypt, SMTP,<br/>lector SAX, PDF/CSV/XLSX, servicios en segundo plano"] --> Application
    Application["InternetCash.Application<br/>servicios de caso de uso, DTO, puertos,<br/>motor de cargas masivas"] --> Domain
    Domain["InternetCash.Domain<br/>entidades con comportamiento, objetos de valor,<br/>reglas, excepciones, constantes"]
```

Las dependencias apuntan hacia el dominio. Api referencia Infrastructure solo como raíz de composición (registro de
dependencias y claims del token); los controladores no usan persistencia.

| Proyecto | Contenido principal |
|---|---|
| `InternetCash.Domain` | `Entities/` (`Turn`, `User`, `Contract`, `Payment`, `CashSession`, `ImportJob`…), `ValueObjects/` (`Money`, `EmailAddress`, `Identification`, `TurnCode`), `Rules/`, `Exceptions/` (`AppException` y 8 subclases), constantes (`Roles`, `TurnStatuses`, `SecurityPolicy`, `BusinessLimits`) |
| `InternetCash.Application` | `Services/` (un servicio por módulo: `AuthAppService`, `CashAppService`, `TurnAppService`, `PaymentAppService`, `ReportAppService`…), `Imports/` (motor de cargas y un manejador por tipo), `Abstractions/` (puertos y opciones), `Dtos/` por módulo, `Common/` (paginación, validación compartida) |
| `InternetCash.Infrastructure` | `Persistence/` (`AppDbContext`, configuraciones EF, migraciones, `StoredProcedures`, `ChangeAudit`), `Services/` (seguridad, correo, documentos, archivos, tiempo), `Imports/` (cola SQL, almacén de archivos, procesadores) |
| `InternetCash.Api` | `Controllers/` (19, uno por recurso), `Infrastructure/` (`AppExceptionHandler`, `CorrelationId`, `RateLimitPolicies`, `ForwardedHeadersSetup`, `RefreshCookie`, salud), `Program.cs` |

### Reglas verificadas

`tests/InternetCash.Tests/ArchitectureTests.cs` (NetArchTest) comprueba estas reglas:

| Regla | Qué impide |
|---|---|
| Domain no depende de otras capas, EF Core ni ASP.NET Core | Que el modelo de negocio conozca la tecnología |
| Application no depende de Infrastructure, Api ni ASP.NET Core | Que los casos de uso conozcan la presentación o los adaptadores |
| Application no depende de `Microsoft.Data.SqlClient`, `EntityFrameworkCore.SqlServer`, `…Storage`, `…Infrastructure`, BCrypt, ClosedXML, JWT ni SMTP | Que se salten los puertos ([ADR 0001](adr/0001-persistence-ports.md)) |
| Infrastructure no depende de Api | Dependencias circulares con la presentación |
| Los controladores no usan `IAppDbContext`, EF Core ni `Infrastructure.Persistence` | Lógica o consultas en la capa HTTP |
| Controladores en `Api.Controllers` con sufijo `Controller` | Convención |
| Las referencias entre proyectos apuntan hacia dentro | Lo mismo, a nivel de ensamblado |

`DomainEncapsulationTests` añade una regla sobre el IL: Application no puede asignar directamente el estado de `Turn`,
`User` ni `Contract` ([ADR 0002](adr/0002-domain-behaviour-and-value-objects.md)). Las tres reglas tienen una prueba
negativa en `docs/evidence/phase3/`.

### Puertos de Application

| Puerto | Implementación (Infrastructure, salvo que se indique) | Para qué |
|---|---|---|
| `IAppDbContext` | `Persistence/AppDbContext` | Consultas LINQ (`DbSet`) y guardado. Al guardar añade la auditoría de los cambios en la misma transacción (`ChangeAudit`) |
| `IAppTransaction` | `Persistence/EfTransaction` | Transacción explícita sin exponer `IDbContextTransaction` |
| `IStoredProcedures` | `Persistence/StoredProcedures` | Operaciones con bloqueo en SQL (`sp_open_cash_session`, `sp_create_turn`…) y el bloqueo de la sesión de caja |
| `IPasswordHasher` | `Services/Security/BCryptPasswordHasher` | Hash de contraseñas (BCrypt, factor 11) |
| `ITokenService` | `Services/Security/JwtTokenService` | Token de acceso de 15 min. El de refresco lo gestiona `AuthAppService` ([ADR 0003](adr/0003-session-tokens.md)) |
| `IEmailSender` | `Services/Email/EmailQueue` → `EmailDispatcher` → `SmtpEmailTransport` | Correo en segundo plano con reintentos |
| `IPasswordResetQueue` | `Services/Email/PasswordResetQueue` → `PasswordResetProcessor` | Recuperación de contraseña con tiempo de respuesta constante |
| `ISpreadsheetReader` | `Services/Files/SpreadsheetReader` | Lectura en streaming de XLSX (SAX de Open XML) y CSV, con validación de la firma y límites de descompresión |
| `IImportFileStore` | `Imports/ImportFileStore` | Archivos de carga pendientes, con nombres aleatorios y SHA-256 |
| `IImportJobQueue` | `Imports/ImportJobQueue` (`UPDLOCK, READPAST`) | Cola persistente de cargas e invitaciones ([ADR 0006](adr/0006-background-imports.md)) |
| `IReceiptRenderer` | `Services/Documents/PdfReceiptRenderer` | Comprobante de pago en PDF, sin librerías externas |
| `ITabularWriter` | `Services/Documents/CsvTabularWriter`, `XlsxTabularWriter` | Exportación de reportes, con protección contra inyección de fórmulas |
| `IClock` | `Services/Time/BusinessClock` | Hora actual (en las pruebas, `TestClock`) |
| `ICurrentUser`, `IAuditActor` | `Api/Infrastructure/CurrentUser`, `HttpAuditActor` | Usuario, rol, IP y correlación de la petición. Fuera de una petición (cargas en segundo plano) se usa `ActorOverride` |

### Canal de una petición

`Program.cs` registra el middleware en este orden:

1. `UseForwardedHeaders`: la IP del cliente, solo si llega desde proxies conocidos.
2. `UseCorrelationId`: `X-Correlation-Id` en la respuesta, en el ámbito de los logs y en la auditoría.
3. `UseExceptionHandler`: `AppExceptionHandler` convierte las excepciones en Problem Details
   ([ADR 0005](adr/0005-error-contract.md)).
4. `UseStatusCodePages`.
5. Swagger, solo en Development.
6. `UseCors`.
7. `UseAuthentication`: JWT, más la validación de que la sesión siga activa en la base de datos.
8. `UseRateLimiter`: va después de autenticar porque las cargas masivas se limitan por usuario.
9. `UseAuthorization`.
10. Controladores y `/health/live`, `/health/ready`.

### Servicios en segundo plano

Todos se registran en `Infrastructure/DependencyInjection.cs` y corren dentro del proceso de la API.

| Servicio | Fuente de trabajo | Qué hace |
|---|---|---|
| `ImportJobProcessor` | Tabla `importjob` (cola SQL) | Procesa las cargas masivas en lotes de 500 con su avance confirmado; reanuda los trabajos abandonados |
| `InvitationDispatcher` | Tabla `userinvitation` | Envía las invitaciones de los usuarios cargados, con reintentos programados |
| `EmailDispatcher` | Cola en memoria (`EmailQueue`) | Envía los correos por SMTP con reintentos |
| `PasswordResetProcessor` | Cola en memoria (`PasswordResetQueue`) | Resuelve las solicitudes de recuperación fuera de la petición |
| `ExpiredTokenCleanupService` | Cada hora | Borra los tokens caducados y las cargas terminadas fuera de la retención ([`DATABASE.md`](DATABASE.md#retención)) |

## Garantías de una operación de caja

Registrar un pago es la operación con más garantías; las demás operaciones de caja siguen el mismo esquema. El
recorrido paso a paso, de Angular a SQL Server y con enlaces al código, está en
[`TECHNICAL_DEFENSE.md` §2](TECHNICAL_DEFENSE.md#2-recorrido-completo-de-angular-a-sql-server).

- **Atomicidad:** el pago, la atención y su auditoría se confirman juntos o no se confirma nada.
- **Exclusividad:** `CashOperationGuard` bloquea la sesión de caja durante la operación. Un cierre de caja o un cierre
  de sesión concurrentes esperan y después reciben 409.
- **Idempotencia:** un doble clic o un reintento tras un corte de red devuelven el mismo pago
  ([ADR 0007](adr/0007-paging-idempotency-and-concurrency.md)).
- **Errores:** cualquier excepción llega a `AppExceptionHandler`. El interceptor de errores de Angular muestra
  `detail`, y `applyServerErrors` coloca los errores de validación junto a cada campo.

Las cargas masivas siguen otro camino (cola en SQL Server y worker en segundo plano, ver «Servicios en segundo
plano»). Su diseño, formato, límites y mediciones están en [`BULK_IMPORTS.md`](BULK_IMPORTS.md).

## Frontend

```mermaid
flowchart TB
    subgraph core["core/"]
        API["api/*.api.ts<br/>un cliente HTTP por recurso"]
        SVC["services/<br/>auth, toast, loading, title"]
        INTC["interceptors/<br/>Auth, Loading, Error, UtcDates"]
        GRD["guards/<br/>autenticación y rol"]
    end
    subgraph shared["shared/"]
        CMP["components/<br/>tablas, paginación, diálogos, KPI, gráficos SVG, carga masiva"]
        STATE["state/<br/>Loadable, serverPage(), submission()"]
        VAL["validators/, utils/"]
    end
    subgraph features["features/ (lazy, *.routes.ts)"]
        AUTH[auth] --- HOME[home] --- DASH[dashboard]
        ADMIN[admin] --- MAN[manager] --- CASH["cashier<br/>CashDeskFacade · CashOperationsFacade"] --- REP[reports]
    end
    features --> shared --> core
    features --> core
```

| Decisión | Detalle | Referencia |
|---|---|---|
| Standalone y lazy | Ningún NgModule. Cada funcionalidad se carga con `loadChildren` desde su `*.routes.ts` | [ADR 0008](adr/0008-standalone-facades-and-ui-state.md) |
| Fachadas por pantalla | `CashDeskFacade` (sesión, cola, cliente) y `CashOperationsFacade` (operaciones) se proveen en el componente, no como singletons: su estado y sus suscripciones terminan al salir de la pantalla | ADR 0008 |
| Un patrón por flujo | Cargas: `Loadable` y `serverPage()`, con estados de carga, error con reintento y vacío. Operaciones: `submission()`, una a la vez y con el error manejado. Flujos del formulario: `takeUntilDestroyed` | `shared/state/` |
| Sesión | Token de acceso en memoria y renovación compartida entre pestañas con Web Locks | `core/services/auth.service.ts` |
| Fechas | La API devuelve UTC sin zona; `UtcDatesInterceptor` las marca como UTC para mostrarlas en hora local | `core/interceptors/utc-dates.ts` |
| Día de negocio | «Hoy», los rangos por defecto y el inicio de cada día se calculan en la zona del negocio (`environment.businessTimeZone`, igual a `App:TimeZone`), no en la del navegador. `check:arch` exige que coincidan y que nadie más calcule fechas con `getTimezoneOffset` | `shared/utils/dates.ts` |
| Guarda automática | `npm run check:arch` falla con componentes de más de 250 líneas, `any`, NgModules, `subscribe` sin manejo de error ni `takeUntilDestroyed`, fechas calculadas fuera de `shared/utils/dates.ts` o una zona del negocio distinta de la de la API | `Frontend/scripts/check-architecture.mjs` |

## Programación orientada a objetos y SOLID

Los ejemplos concretos de cada principio, con enlaces al código y el contraejemplo consciente (`IAppDbContext`
expone `DbSet<T>`, ADR 0001), están en [`TECHNICAL_DEFENSE.md` §5](TECHNICAL_DEFENSE.md#5-poo-y-solid-en-el-código-real).

## Despliegue

Los contenedores, el perfil de producción con logins separados, el proxy TLS y los respaldos están en
[`DEPLOYMENT.md`](DEPLOYMENT.md) y en [ADR 0010](adr/0010-deployment-least-privilege-and-recovery.md).

## Limitaciones conocidas

- **Application usa EF Core como librería de consultas** (`DbSet` en `IAppDbContext`). Es una decisión explícita
  ([ADR 0001](adr/0001-persistence-ports.md)): envolver LINQ en repositorios genéricos duplicaría su API sin
  beneficio.
- **Setters públicos en las entidades** ([ADR 0002](adr/0002-domain-behaviour-and-value-objects.md)). Lo que protege
  el estado es la regla sobre el IL, no el compilador.
- **`AppExceptionHandler`** relaciona excepciones con estados HTTP en una tabla. Una excepción nueva exige añadir una
  fila: se prefirió que la capa de dominio no conozca los códigos HTTP.
- **Colas de correo y recuperación en memoria**, y servicios en segundo plano en el mismo proceso que la API. Es
  adecuado para una instancia. Para escalar en horizontal habría que moverlos a la cola SQL o separarlos en un
  proceso aparte.
