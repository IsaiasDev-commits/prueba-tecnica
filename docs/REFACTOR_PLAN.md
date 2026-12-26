# InternetCash 2.0: plan de refactorización y evolución a MVP

> Rama: `feat/internetcash-v2-mvp` · Versión evaluada preservada en la etiqueta `v1.0-evaluacion` (commit `17be281`).
> Fecha de la auditoría: 2026-12-12. Este documento se actualiza al cerrar cada fase (sección 9).

## 0. Cómo leer este documento

- **Hallazgo**: problema verificado en el código, con su ruta. Las cifras salen de mediciones o de conteos sobre el
  repositorio, no de estimaciones, salvo que se indique "(estimación)".
- **Severidad**: Alta = riesgo de pérdida de datos, de seguridad o de dinero, o bloquea el MVP. Media = deuda que
  limita escalar o mantener. Baja = calidad o estilo.
- **D-n**: decisión arquitectónica que **requiere aprobación** antes de implementarse (sección 6).

---

## 1. Estado de partida

### 1.1 Preservación del trabajo existente

| Acción | Resultado |
|---|---|
| Etiqueta anotada `v1.0-evaluacion` → `17be281` | Versión exacta presentada a la evaluación |
| Rama `feat/internetcash-v2-mvp` creada desde `main` | `main` no se modifica; sin push |
| Trabajo local sin commit (cuenta bloqueada → 403 con aviso, 49 archivos) | Registrado **sin cambios** en `5790d9f` (código) y `64fa3af` (informes y evidencias) |

### 1.2 Línea base (evidencia en `docs/evidence/baseline/`)

| Verificación | Herramienta | Resultado |
|---|---|---|
| Compilación backend (Release) | SDK .NET 10 en contenedor (`dn.sh`) | OK, 0 warnings, 0 errores |
| Pruebas backend | xUnit (EF Core InMemory) | **76/76** superadas, 7 s |
| Compilación frontend (producción) | Angular CLI 21 | OK. Inicial: 785 kB sin comprimir / 157 kB transferidos |
| Pruebas frontend | Vitest | **14/14** superadas (3 archivos) |
| Vulnerabilidades NuGet | `dotnet list package --vulnerable` | **1 Alta**: `Microsoft.Bcl.Cryptography 10.0.2` transitiva ([GHSA-jhxf-6qff-p2jg](https://github.com/advisories/GHSA-jhxf-6qff-p2jg)) |
| Vulnerabilidades npm (producción) | `npm audit --omit=dev` | 0 |
| Vulnerabilidades npm (desarrollo) | `npm audit` | 15 (14 moderadas, 1 alta `tar`), solo herramientas de compilación |

Entorno local: solo hay SDK .NET 9 instalado; .NET 10 se ejecuta en contenedor (`dn.sh`). El CI deberá usar
`actions/setup-dotnet@v4` con 10.0.x.

### 1.3 Inventario funcional (verificado en código)

| Módulo | Implementado | Dónde |
|---|---|---|
| Login JWT + sesión única revocable en BD, bloqueo a los 3 intentos | Sí | `AuthAppService`, `Program.cs` (`OnTokenValidated`) |
| Recuperación de contraseña (token SHA-256, un uso, 30 min, sin enumeración) | Sí | `AuthAppService.ForgotPasswordAsync/ResetPasswordAsync` |
| Usuarios: CRUD, aprobación de los creados por un gestor, estados, borrado lógico | Sí | `UserAppService` |
| Carga masiva de usuarios y clientes (.xlsx/.csv) | Sí, **síncrona y limitada** (ver 2.4) | `UserAppService.BulkCreateAsync`, `ClientAppService.BulkCreateAsync` |
| Cajas: CRUD, máx. 2 cajeros (SP), apertura exclusiva (SP + índice filtrado) | Sí | `CashAppService`, `sp_assign_user_cash`, `sp_open_cash_session` |
| Turnos: código `XX0000` por tipo y día (SP), cola, llamar, finalizar, anular, reasignar | Sí | `TurnAppService`, `sp_create_turn` |
| Contratos: alta, cambio de servicio (SP), forma de pago, cancelación | Sí | `ContractAppService`, `sp_change_contract_service` |
| Pagos y atenciones ligados a un turno en atención | Sí | `PaymentAppService`, `AttentionAppService` |
| Servicios, equipos y catálogos | Sí | `CatalogAppServices.cs` |
| Inicio por rol y dashboard de administrador | Sí | `ReportingAppServices.cs` |
| Menú dinámico desde BD | Sí | `MenuAppService` |
| Arqueo/cierre de caja, comprobantes, reportes exportables, auditoría | **No** | (MVP, fase 8) |

85 endpoints en 15 controladores. Los informes previos (`FINAL_REPORT.md`, `AUDIT_REPORT.md`) documentan la
verificación funcional E2E de la v1; esa evidencia se volverá a generar con la v2.

---

## 2. Hallazgos

### 2.1 Observaciones de la evaluación: organización del código (backend)

| # | Hallazgo | Evidencia | Sev. |
|---|---|---|---|
| E1 | 21 entidades en un solo archivo | `Domain/Entities/Entities.cs` (260 líneas) | Media |
| E2 | 51 DTO en un solo archivo, sin agrupar por módulo | `Application/Dtos/Dtos.cs` | Media |
| E3 | 15 controladores repartidos en 4 archivos (`AuthControllers.cs` contiene Auth, Menu, Home y Dashboard) | `Api/Controllers/*.cs` | Media |
| E4 | 21 configuraciones EF en un archivo | `Persistence/Configurations.cs` (380 líneas) | Media |
| E5 | 8 tipos en `InfrastructureServices.cs` (JWT, BCrypt, SMTP, lector de hojas, reloj, opciones, claims) | `Infrastructure/Services/` | Media |
| E6 | Clases auxiliares escondidas en archivos de servicio: `CashOperation`, `CashOperationGuard` y `SessionTerminator` en `CashAppService.cs`; `AttentionAppService` en `PaymentAppService.cs`; `Home`+`Dashboard` en `ReportingAppServices.cs`; `CurrentUser`, middleware y `ApiError` en `ApiInfrastructure.cs`; `BulkFile` en un archivo de controladores | varios | Media |
| E7 | Duplicación: `SaveUniqueAsync` (usuarios, clientes, catálogos), `SaveConcurrentAsync` (contratos, turnos), `Get(row, …)` (ambas cargas masivas) | `Application/Services/*` | Media |
| E8 | Detección de violaciones de unicidad **por texto del mensaje** (`Contains("UNIQUE")`/`"duplicate"`): depende del idioma y la versión de SQL Server. `StoredProcedures.cs` ya usa los números 2601/2627, pero Application no puede hacerlo | `UserAppService.cs:279`, `ClientAppService.cs:170`, `CatalogAppServices.cs:297` | Media |
| E9 | Valores mágicos: `99_999_999m`, `500`, `400`, `12`/`1..60` meses, `5 * 1024 * 1024`, `workFactor: 11`, `TimeSpan.FromMinutes(1)`, mapeo `50013/50014/50003/50004` | servicios y controladores | Baja |
| E10 | Listas de roles concatenadas a mano en atributos (`Roles.Cashier + "," + Roles.Admin`) | controladores | Baja |

### 2.2 Observaciones de la evaluación: frontend

| # | Hallazgo | Evidencia | Sev. |
|---|---|---|---|
| F1 | Componentes excesivamente grandes: `admin.module.ts` 663 líneas con 4 componentes; `cash-process.component.ts` 621 líneas (caja, cola, cliente, 6 formularios y polling); `manager.module.ts` 398 líneas con 3 componentes | `features/*` | Alta |
| F2 | **Ninguna** plantilla separada: 12 archivos con `template:` en línea y 0 `templateUrl` | `app/**` | Media |
| F3 | **Cargas sin manejo de error ni fin de loading**: el patrón `api.list().subscribe(x => { this.items.set(x); this.loaded.set(true); })` deja `loaded=false` para siempre si la petición falla (esqueleto infinito). Ej.: `admin.module.ts:312`, `:447`, `manager.module.ts:119` | 75 `subscribe`, 76 sin rama `error` | Alta |
| F4 | Suscripciones sin ciclo de vida: 75 `subscribe` y solo 3 usos de `ngOnDestroy`/`unsubscribe`/`takeUntilDestroyed`; los `valueChanges.subscribe` de `cash-process.component.ts:397-398` nunca se liberan | `features/*` | Media |
| F5 | 43 literales de estado (`'ACT'`, `'PEN'`, `'EAT'`…) repartidos por las plantillas y el código | `app/**` | Media |
| F6 | El dashboard descarga **todos** los turnos y **todos** los pagos para calcular en el navegador (`forkJoin({ turns: list({}), payments: list() })`) | `dashboard.module.ts:316` | Alta (escala) |
| F7 | Mezcla de responsabilidades: los componentes llaman a la API, componen mensajes de negocio y gestionan formularios; no hay capa de fachada o estado por feature | `features/*` | Media |
| F8 | Cobertura mínima: 3 archivos de prueba (guards, interceptor de fechas, validadores); ningún componente probado | `**/*.spec.ts` | Media |
| F9 | `api.services.ts` agrupa 14 clientes HTTP y `core.services.ts` mezcla autenticación, toasts y loading | `core/services/` | Baja |

### 2.3 Arquitectura y POO

| # | Hallazgo | Sev. |
|---|---|---|
| A1 | **Application depende de EF Core** (32 archivos importan `Microsoft.EntityFrameworkCore`). `IAppDbContext` expone `DbSet<T>` y `DatabaseFacade`, con lo que los servicios abren transacciones directamente. La dirección de dependencias de proyectos sí es correcta (Api → Infrastructure → Application → Domain). Ver D-1 | Media |
| A2 | **Modelo de dominio anémico**: todas las propiedades tienen `set` público y las máquinas de estados viven en los servicios: turno (`PEN→EAT→ATE/ANU` en `TurnAppService`), usuario (`PEN→ACT/INA`, bloqueo por intentos en `AuthAppService`), contrato (`VIG/REN→SUS/CAN` en `ContractAppService`) | Media |
| A3 | Sin objetos de valor: dinero (redondeo y rango en `PaymentAppService.cs:49`), correo, identificación, código de turno se validan como `string`/`decimal` sueltos | Media |
| A4 | Servicios de aplicación concretos de 180-320 líneas con 5-7 dependencias que mezclan consultas, comandos y carga masiva (`UserAppService`) | Media |
| A5 | No hay pruebas de arquitectura que impidan regresiones de dependencias | Media |
| A6 | Ids de rol (`Roles.AdminId = 1`) acoplados a los datos semilla; aceptable, pero debe documentarse como invariante | Baja |

### 2.4 Cargas masivas

| # | Hallazgo | Sev. |
|---|---|---|
| B1 | **Truncamiento silencioso**: `SpreadsheetReader` aplica `Take(MaxRows)` con `MaxRows = 5000` (`InfrastructureServices.cs:142,166,192`). Un archivo de 10 000 filas crea como máximo 5000 registros y responde OK sin mencionar las demás | **Alta** |
| B2 | Todo se procesa dentro de la petición HTTP: lectura, validación, hash BCrypt (factor 11) por fila e inserción. El tiempo crece linealmente con las filas y queda acotado por el timeout del proxy (`proxy_read_timeout 120s` en nginx) | Alta |
| B3 | N+1: 2 consultas `AnyAsync` por fila de usuario y 1 por fila de cliente (≈10 000 consultas para 5000 usuarios) | Alta |
| B4 | Archivo completo en memoria: `List<Dictionary<string,string>>` + DOM completo de ClosedXML | Media |
| B5 | Un único `SaveChanges` al final: un conflicto de unicidad concurrente descarta **todas** las filas válidas (409) | Media |
| B6 | Sin estado persistido, progreso, reintentos, idempotencia ni reporte descargable; reenviar el mismo archivo duplica el trabajo (los duplicados se rechazan por fila, pero sin trazabilidad) | Alta |
| B7 | Validación de archivo solo por extensión; sin comprobar firma (ZIP `PK` para .xlsx) ni límites de descompresión | Media |
| B8 | Las contraseñas de la carga de usuarios viajan en texto plano dentro del archivo; hoy no se persisten, pero un diseño asíncrono que guarde el archivo debe tratarlas (ver D-3) | Alta (diseño) |

### 2.5 Rendimiento

| # | Hallazgo | Sev. |
|---|---|---|
| P1 | **Ningún listado está paginado** (0 usos de `Skip`/`Take` en Application): usuarios, clientes, turnos, contratos, pagos y atenciones devuelven tablas completas | Alta |
| P2 | Búsquedas `Contains` → `LIKE '%x%'` no aprovechan índices | Media |
| P3 | La proyección de `CashDto` ejecuta 3 subconsultas correlacionadas idénticas sobre `cashsession` | Baja |
| P4 | `ValidateSessionAsync` hace una consulta a BD por petición autenticada (precio de la revocación inmediata; decisión consciente que hay que medir) | Media |
| P5 | No existe ninguna medición de rendimiento previa: **toda optimización se validará con medición antes/después** (fase 6) | n/a |

### 2.6 Concurrencia y transacciones

Base sólida que se **conserva**: los SP usan `UPDLOCK, HOLDLOCK` y `XACT_ABORT`; índices únicos filtrados
`UX_cashsession_open_cash/user`; `rowversion` en `Turn` y `Contract`; `CashOperationGuard` bloquea la sesión de caja
durante cada operación; el token de recuperación se consume atómicamente (`UsedAt` como token de concurrencia).

| # | Hallazgo | Sev. |
|---|---|---|
| C1 | **Pagos sin idempotencia**: un doble clic o un reintento de red registra el pago dos veces | **Alta** |
| C2 | La anulación de pagos (`PaymentAppService.DeleteAsync`) no registra motivo, usuario ni fecha | Alta |
| C3 | Las pruebas de backend usan EF **InMemory**, que no soporta transacciones, SP, `rowversion` ni índices filtrados: las reglas de concurrencia solo se verifican con un script Node contra el stack levantado (`tests/concurrency/concurrency-check.mjs`), fuera del CI | Alta |
| C4 | Sin estrategia de reintento ante deadlock (1205); `EnableRetryOnFailure` es incompatible con transacciones abiertas manualmente sin envolverlas en la estrategia de ejecución | Media |
| C5 | Nivel de aislamiento y `READ_COMMITTED_SNAPSHOT` no documentados ni verificados | Media |

### 2.7 Seguridad (OWASP)

| # | Hallazgo | Sev. |
|---|---|---|
| S1 | JWT de 8 h en `localStorage` (`core.services.ts:50`): un XSS podría exfiltrarlo. Sin refresh token. Mitigación existente: Angular escapa las plantillas y la sesión se revoca en BD. Ver D-2 | Media |
| S2 | **Sin rate limiting** en login, recuperación de contraseña ni cargas masivas (ya reconocido como O4 en `FINAL_REPORT.md`); el bloqueo por usuario permite bloquear cuentas ajenas a propósito | Alta |
| S3 | Dependencia transitiva vulnerable `Microsoft.Bcl.Cryptography 10.0.2` (Alta) | Alta |
| S4 | Swagger expuesto en todos los entornos, también vía nginx (`/swagger/`) | Media |
| S5 | `ForgotPasswordAsync` responde antes cuando el correo no existe y espera al SMTP cuando sí: la diferencia de tiempo permite enumerar correos | Media |
| S6 | Sin auditoría de acciones administrativas ni financieras | Alta (MVP) |
| S7 | IP registrada = IP del proxy nginx (no se procesan `X-Forwarded-For`) | Baja |
| S8 | El frontend envía `X-Request-Id`, pero el backend lo ignora: no hay correlación de logs | Media |
| S9 | Imagen nginx ejecutada como root; imágenes `mssql:2022-latest` y `mailpit:latest` sin versión fija | Media |
| S10 | Credenciales de desarrollo en `appsettings.Development.json` y valores por defecto de compose. **Mitigado** por `DevelopmentCredentials`, que impide arrancar fuera de Development con ellas. Se mantiene y se documenta | Baja |
| S11 | El log de `SmtpEmailSender` registra el correo del destinatario (dato personal) | Baja |

Verificado sin hallazgos: consultas parametrizadas (EF e `ExecuteSqlInterpolated`), sin SQL dinámico concatenado;
autorización por rol en los 85 endpoints; IDOR de turnos acotado a las cajas del cajero; recuperación de contraseña sin
enumeración por respuesta; cabeceras `nosniff`/`X-Frame-Options` en nginx; CORS con lista blanca.

### 2.8 Errores y observabilidad

| # | Hallazgo | Sev. |
|---|---|---|
| O1 | Formato de error propio (`ApiError`) en lugar de Problem Details (RFC 9457), sin códigos de error estables para el cliente | Media |
| O2 | `/health` solo indica que el proceso vive: no comprueba SQL Server | Media |
| O3 | Sin logging estructurado configurado, sin métricas ni trazas | Media |

### 2.9 Pruebas, Docker y CI

| # | Hallazgo | Sev. |
|---|---|---|
| T1 | Las pruebas E2E (Playwright), la auditoría de endpoints y la de concurrencia son scripts Node sueltos en `audit/` y `tests/concurrency/`, ejecutados a mano | Media |
| T2 | No hay CI (`.github/` no existe) | Alta |
| T3 | Las migraciones se aplican al arrancar la API (`DbInitializer.cs:45`): válido para una instancia, con carrera si hay varias réplicas | Baja (documentar) |
| T4 | Sin estrategia de respaldo y restauración de SQL Server | Media |

---

## 3. Arquitectura objetivo

Monolito modular en capas Onion. **Sin microservicios, colas externas ni Kubernetes**: el volumen esperado (una red
de cajas de un ISP) no lo justifica y multiplicaría los puntos de fallo.

```mermaid
flowchart LR
  subgraph Api["InternetCash.Api"]
    C[Controllers por recurso] --> MW[Middleware: ProblemDetails, CorrelationId, RateLimiter]
  end
  subgraph App["InternetCash.Application"]
    UC[Servicios por módulo<br/>Users · Clients · Cash · Turns · Contracts · Payments · Imports · Reports]
    PORTS[Puertos: IAppDbContext, IUnitOfWork, IClock,<br/>IPasswordHasher, IImportQueue, IAuditLog…]
  end
  subgraph Dom["InternetCash.Domain"]
    E[Entidades con comportamiento] --- VO[Objetos de valor: Money, Email, Identification, TurnCode]
  end
  subgraph Inf["InternetCash.Infrastructure"]
    EF[EF Core + SQL Server + SP] --- BG[ImportWorker: BackgroundService]
    EF --- SEC[JWT, BCrypt, SMTP, lector de archivos]
  end
  Api --> App --> Dom
  Inf --> App
  Api -. composición DI .-> Inf
```

Organización por módulo funcional en cada capa (`Application/Users/`, `Application/Payments/`…), un tipo por archivo.

---

## 4. Fases, alcance y criterios de aceptación

Regla para todas las fases: compilación y pruebas en verde antes de cada commit; commits pequeños con Conventional
Commits; sin push; resultados reales registrados en la sección 9 y en `docs/evidence/`.

| Fase | Alcance | Criterios de aceptación |
|---|---|---|
| **1. Auditoría y línea base** | Este documento, rama, etiqueta, evidencia | ✅ Ver sección 9 |
| **2. Observaciones de la evaluación** | E1-E10: un tipo por archivo (entidades, DTO por módulo, controladores, configuraciones EF, servicios de infraestructura); helpers compartidos (`DbErrors`, `SpreadsheetRow`); constantes centralizadas. F2: plantillas y estilos en archivos propios. **Refactorización pura: sin cambiar comportamiento ni contratos HTTP** | 76/76 + 14/14 pruebas sin modificar sus expectativas; mismos 85 endpoints (comparación del `swagger.json` antes/después); 0 archivos C# con más de un tipo público (salvo DTO `record` anidados justificados) |
| **3. Arquitectura y POO** | D-1; comportamiento en entidades (`Turn.Call/Finish/Cancel`, `User.Approve/Reject/RegisterFailedLogin`, `Contract.Cancel/ChangePaymentMethod`); objetos de valor `Money`, `Email`, `Identification`, `TurnCode`; pruebas de arquitectura (NetArchTest) | Las reglas de dependencia fallan si se violan (prueba negativa demostrada); pruebas unitarias de dominio sin BD; sin cambio de esquema salvo los conversores EF |
| **4. Backend y seguridad** | Problem Details + códigos de error; correlation id; health check de SQL; rate limiting; Swagger solo en Development; parche S3; S5 (correo en segundo plano); auditoría (`AuditLog`); D-2 si se aprueba; `ForwardedHeaders` | Pruebas de integración de rate limit (429), de 401/403 por rol en todos los endpoints y de que producción no expone trazas |
| **5. Cargas masivas** | D-3/D-4: `ImportJob` + `ImportJobError`, 202 Accepted, `BackgroundService` con cola en SQL, lotes de 500 configurables, lectura progresiva (CSV en streaming; XLSX con lector SAX), duplicados en archivo y BD por lote, idempotencia por SHA-256 del archivo, reanudación tras reinicio, reporte CSV de errores, limpieza de temporales, pantalla Angular de progreso | Pruebas con 100 / 1 000 / 5 000 / 10 000 / 50 000 / 100 000 filas: tiempo, memoria (working set y GC), duplicados, errores y 3 cargas concurrentes, registradas en `docs/BULK_IMPORTS.md` |
| **6. Rendimiento y concurrencia** | Paginación de servidor (D-5); índices verificados con planes de ejecución; `AsNoTracking`/proyecciones; idempotencia de pagos (`Idempotency-Key`); anulación de pagos con motivo; pruebas de concurrencia con SQL real en xUnit (Testcontainers); reintento ante deadlock donde sea seguro | Medición antes/después con k6 (contenedor) de los endpoints de listado y operación; las reglas de 2 cajeros, apertura exclusiva, turno único y pago idempotente verificadas con N peticiones paralelas en CI |
| **7. Frontend y UX** | División de `admin`, `manager`, `cash-process` en componentes por responsabilidad; fachadas por feature; `takeUntilDestroyed`; patrón único de carga/error/vacío; constantes y enums; tipado estricto sin `any`; accesibilidad (teclado, contraste, `aria`); D-6 | Ningún componente > 250 líneas de TS; 0 `subscribe` sin manejo de error en cargas; pruebas Vitest de los componentes divididos; Lighthouse de accesibilidad ≥ 90 en login, inicio y caja |
| **8. Funcionalidades MVP** | Priorizadas en la sección 7 | Cada funcionalidad con pruebas de backend y E2E |
| **9. Pruebas integrales** | Integración con SQL Server real (Testcontainers), E2E Playwright de los 3 perfiles integrados en un runner, regresión | Suite completa en verde, resultados en `docs/TESTING.md` |
| **10. Docker, CI/CD, documentación** | nginx sin privilegios, imágenes con versión fija, health checks, GitHub Actions (build, test, análisis estático, `dependency-review`, `npm audit`), respaldo/restauración, documentación de la sección 15 del encargo con ADR | `docker compose up` desde cero levanta el sistema; workflow validado localmente con `act` o en una ejecución autorizada |
| **11. Auditoría final** | Revisión cruzada de criterios, rangos de línea en `TECHNICAL_DEFENSE.md` verificados al final | Todos los criterios del encargo con evidencia o limitación documentada |

---

## 5. Riesgos

| Riesgo | Mitigación |
|---|---|
| La refactorización estructural (fase 2) rompe comportamiento sin que las pruebas lo detecten, porque InMemory no cubre SQL real | Fase 2 sin cambios de lógica; diff del `swagger.json`; adelantar a la fase 2 la base de pruebas con Testcontainers para los flujos críticos (si se aprueba D-7) |
| Cambios de contrato HTTP (paginación, Problem Details, 202) rompen Postman, el E2E y el frontend | Cambios en la misma fase en backend, frontend y Postman; versión de contrato documentada |
| El mecanismo de autenticación (D-2) introduce CSRF o rompe la sesión única | Cookie `SameSite=Strict` limitada a la ruta `/api/auth/refresh` + validación de `Origin`; pruebas específicas |
| Carga de 100 000 filas con BCrypt factor 11: el coste de CPU domina (estimación: decenas de minutos en un solo hilo) | Hash en paralelo acotado; medir y documentar el tiempo real; D-3 reduce el problema |
| El historial se vuelve ilegible | Un commit por unidad lógica; el plan registra los hashes por fase |

---

## 6. Decisiones que requieren aprobación

| # | Decisión | Alternativas | Recomendación y motivo |
|---|---|---|---|
| **D-1** | Acoplamiento de Application a EF Core | (a) Mantener `IAppDbContext` con `DbSet` (EF como dependencia aceptada de Application) y sacar las transacciones y la traducción de errores de BD a puertos (`IUnitOfWork`, `IDbErrorTranslator`); (b) repositorios por agregado + especificaciones | **(a)**. `DbSet` ya es un repositorio y unidad de trabajo; envolverlo en repositorios genéricos duplica la API de LINQ sin beneficio y empeora las proyecciones. Se elimina lo que de verdad filtra infraestructura (`DatabaseFacade`, `DbUpdateException`). Se documenta en un ADR |
| **D-2** | Sesión en el navegador | (a) Mantener JWT en `localStorage`; (b) access token corto (15 min) en memoria + refresh token rotativo en cookie `HttpOnly; Secure; SameSite=Strict`, guardado como hash, con detección de reutilización; (c) sesión solo por cookie | **(b)**. Elimina el robo de token por XSS sin perder la revocación en BD. Cambia el flujo de login del frontend y añade un endpoint `/auth/refresh` |
| **D-3** | Contraseñas en la carga masiva de usuarios | (a) Mantener la columna `password` del archivo, procesar en memoria y borrar el temporal en cuanto se lee; (b) eliminar la columna: cada usuario se crea sin contraseña utilizable y recibe un correo de "establezca su contraseña" (mismo mecanismo que la recuperación) | **(b)**. Ninguna contraseña en claro en disco, logs ni reportes, y se elimina el BCrypt por fila del lote (el coste se paga cuando el usuario la establece). **Cambia el formato del archivo de carga** documentado en el enunciado, por eso necesita aprobación. Si se prefiere (a), el archivo temporal se cifra con Data Protection y se borra tras el lote |
| **D-4** | Motor de procesamiento en segundo plano | (a) `BackgroundService` + tabla `ImportJob` como cola persistente (reclamo con `UPDLOCK, READPAST`); (b) Hangfire; (c) broker externo (RabbitMQ) | **(a)**. Persistente y recuperable sin infraestructura nueva y con el mismo SQL Server. Hangfire añade ~10 tablas, su panel y una dependencia para un único tipo de trabajo; un broker es desproporcionado. Se reevaluará si aparecen más tipos de trabajos (correos, reportes programados) |
| **D-5** | Contrato de paginación | (a) Respuesta `{ items, page, pageSize, totalCount }` en los listados que crecen (clientes, turnos, contratos, pagos, atenciones, usuarios), con `pageSize` máx. 100; (b) paginación por cursor | **(a)**. Las pantallas actuales ya paginan en el cliente con totales; el volumen no requiere cursores. **Cambio incompatible** del contrato de esos 6 listados (frontend y Postman se adaptan en la misma fase) |
| **D-6** | Arquitectura Angular | (a) Mantener NgModules y dividir componentes; (b) migrar a componentes standalone por feature con `loadComponent`/`loadChildren` de rutas | **(b) de forma incremental**, feature por feature, aprovechando la división obligatoria de la fase 7. Angular 21 ya es standalone por defecto y la migración tiene esquema oficial (`ng g @angular/core:standalone`). Riesgo bajo porque cada feature ya se carga en lazy |
| **D-7** | Pruebas de integración con SQL real | (a) Testcontainers (`mcr.microsoft.com/mssql/server`) en xUnit; (b) base compartida de docker compose | **(a)**. Aislamiento por ejecución y funciona en GitHub Actions (runners Linux con Docker). Requiere Docker en la máquina que ejecuta las pruebas, igual que hoy |

---

## 7. Funcionalidades MVP: priorización

| Prioridad | Funcionalidad | Motivo |
|---|---|---|
| **MVP** | Apertura y cierre de caja con **arqueo** (efectivo declarado vs. pagos registrados en la sesión, diferencia y observación) | Control financiero básico de cualquier caja |
| **MVP** | Resumen diario de ingresos por caja, cajero y forma de pago | Lo pide cualquier supervisor el primer día |
| **MVP** | Comprobante de pago descargable (PDF) | El cliente necesita constancia del pago |
| **MVP** | Auditoría de acciones administrativas y financieras (quién, qué, cuándo, antes/después sin secretos) | Requisito de trazabilidad; base de la anulación de pagos con motivo |
| **MVP** | Historial del cliente (contratos, cambios, pagos, atenciones) | La información ya existe; falta reunirla |
| **MVP** | Reporte exportable (CSV/XLSX) de pagos y turnos por rango | Sustituye la descarga masiva actual del dashboard |
| Backlog | Conciliación de caja entre sesiones, notificaciones, gestión de permisos granulares (más allá de los 3 roles), configuración empresarial (datos fiscales, logo), historial de cambios de contrato como vista propia (hoy se reconstruye con `previouscontractid`) | Útiles, pero no bloquean la operación del MVP |

---

## 8. Documentación prevista (fase 10)

`README.md`, `CLAUDE.md`, `CHANGELOG.md` y en `docs/`: `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md`,
`DEPLOYMENT.md`, `TESTING.md`, `PERFORMANCE.md`, `BULK_IMPORTS.md`, `REFACTOR_REPORT.md`, `TECHNICAL_DEFENSE.md` y
`docs/adr/` (un ADR por decisión D-n aprobada). `DEFENSA_TECNICA.md` (privado, ignorado por git) no se modifica.

---

## 9. Registro de avance

| Fase | Estado | Commits | Resultado verificado |
|---|---|---|---|
| 1. Auditoría y línea base | ✅ Completa | `5790d9f`, `64fa3af` (trabajo previo preservado), commit de este plan | Backend 76/76, frontend 14/14, builds OK, 1 vulnerabilidad Alta (S3) |
| 2. Correcciones de la evaluación | ✅ Completa (con pendientes trasladados, ver 9.2) | backend `5124be0`…`a23360b` (9); frontend `64329ae`…`566006c` (10) | Backend 0 errores, 76/76; contrato OpenAPI idéntico; modelo EF sin cambios pendientes. Frontend build OK, 14 → 35 pruebas, todas en verde |
| 3. Arquitectura y POO | ✅ Completa (con desviación documentada en A3 y pendientes en 9.4) | `582c0ff`, `c682302`, `7f22140`, `34812f5`, `34ce009` + documentación | Backend 0 errores, 76 → 118 pruebas, todas en verde, sin modificar ninguna de las 76 previas; OpenAPI idéntico a v1; modelo EF sin cambios pendientes |
| 4. Backend y seguridad | ✅ Completa (con pendientes en 9.6) | `822c592`, `9f803c7`, `5f70fd2`, `97fee34`, `8a4c4d2`, `06a0643`, `166d05d`, `6c00a22` + documentación | Backend 0 advertencias; unitarias 118 → 122 e integración 0 → 39 (SQL Server real), todas en verde; frontend 35 → 44; sin paquetes vulnerables; OpenAPI de v1 sin operaciones eliminadas ni modificadas (2 añadidas) |
| 5. Cargas masivas | ✅ Completa (con pendientes en 9.8) | `610cdaa`, `ce0683b`, `9b54a49`, `f4aa53f`, `c928be4` + documentación | Backend 0 advertencias; unitarias 122 → 132 e integración 39 → 56, todas en verde; frontend 44 → 51; Newman completo 257/257; 100 000 filas sin truncar; 5000 usuarios de 523 s a 2,1 s |
| 6. Rendimiento y concurrencia | ✅ Completa (con pendientes en 9.10) | `e0ff375`, `0f664cb`, `acaf56f`, `8fc0af7`, `33d3ecd`, `2348d2c`, `3e66602`, `03e26b5`, `0d4db8b`, `a4308df`, `a1fd6ce` + documentación | Backend 0 advertencias; unitarias 132 → 136 e integración 56 → 89 (SQL Server real), todas en verde; frontend 51 → 62; Newman 191 peticiones / 277 aserciones sin fallos; listados de 0,6–1,4 s y 31–80 MB a 9–17 ms y < 10 KB; 0 interbloqueos en ~5 250 ciclos de escritura concurrente |
| 7. Frontend y UX | ✅ Completa (con pendientes en 9.12) | `1ca0d22`, `4c421f0`…`e7bc976` (D-6, 10), `9345047`, `d9f7dc0`, `74a6e0a`, `ac71386`, `d1a88a7`, `4cd2fcb`, `f1d0413`, `98ac04b`, `30b34ee`, `35b58cd`, `952bd66` + documentación | Frontend 62 → 92 pruebas, todas en verde; 0 NgModules y 0 `standalone: false`; componente mayor 173 líneas (antes 346); `subscribe` directos 52 → 14, todos con error o ligados al ciclo de vida; Lighthouse de accesibilidad 100/100/100/100 (antes 100/96/96/96); recorrido de caja en Chrome 12/12; bundle inicial −12 % |
| 8. Funcionalidades MVP | ✅ Completa (con pendientes en 9.14) | `9207cf0`, `9d0d651`, `7fc9c41`, `90956cd`, `dcfcce7`, `ec1d409`, `851975c` + documentación | Las 6 funcionalidades de la sección 7, cada una con pruebas de backend (unitarias e integración con SQL Server real), de componente y E2E en Chrome. Backend 0 advertencias; unitarias 136 → 169 e integración 89 → 106, todas en verde; frontend 92 → 113; recorridos en Chrome 16/16 (caja con arqueo y comprobante) y 15/15 (historial, reportes, exportación, auditoría); 20/20 rutas; Newman 191 peticiones / 277 aserciones sin fallos. Corregido un fallo de la fase 5 que vaciaba todas las descargas |
| 9. Pruebas integrales | ✅ Completa (con limitaciones en 9.16) | `7490674`, `b4b17db`, `b5e01b2`, `c6db6da`, `a2f952c`, `e46c593`, `22ebdc1` + documentación | Runner único `scripts/test-all.mjs` sobre un stack limpio: 15/15 pasos en 9 min 16 s. Backend 0 advertencias, unitarias 169 e integración 106 (SQL Server real); frontend 113 → 114; E2E Playwright de los 3 perfiles 52/52 (3 ejecuciones seguidas más la del runner, sin reintentos); Newman 190 peticiones / 277 aserciones; batería de endpoints 998 → 1104 verificaciones y 85 → 100 endpoints, 0 respuestas 5xx; concurrencia real 14/14. Resultados en `docs/TESTING.md` |
| 10. Docker, CI/CD y documentación | ✅ Completa (con limitaciones en 9.18) | `94e157b`, `c7eda5b`, `472fb98`, `f120b01`, `5d8c106`, `c9b8725`, `80eb55d`, `c233300`, `5561019`, `8510179`, `3ecf473`, `bbb1037`, `8e5e6d9` + documentación (`16ea43b`, `7cd9717`, `bf89f70`, `0d48999`) | Runner completo sobre imágenes endurecidas: 15/15 pasos en 12 min 41 s. Backend 0 advertencias; unitarias 169 e integración 106 → 110 (SQL Server real); frontend 114; E2E 52/52; Newman 190/277; batería 1104/1104; concurrencia 14/14. Perfil de producción levantado desde cero con logins separados; respaldo y restauración a un punto verificados; workflows validados con `actionlint`, **sin ejecutar en GitHub** (requiere publicar el repositorio) |
| 11. Auditoría final | ✅ Completa (con limitaciones en 9.20) | `6a3f521`, `193987a`, `ef65996`, `4b7c75e`, `36a621a` + este registro | Runner completo: 15/15 pasos en 12 min 28 s. Backend 0 advertencias; unitarias 169 → 170 e integración 110 (SQL Server real); frontend 114; E2E 52/52; Newman 190/277; batería 1104/1104; concurrencia 14/14. 92 referencias de código de `TECHNICAL_DEFENSE.md` verificadas, con control negativo. Los 13 criterios del encargo con evidencia o limitación en `REFACTOR_REPORT.md` |

### 9.1 Fase 2 — qué se hizo y cómo se verificó

**Backend (E1–E10, sin cambios de comportamiento).**

| Hallazgo | Cambio | Commit |
|---|---|---|
| — | `Directory.Build.props`: `EnforceCodeStyleInBuild` + `GenerateDocumentationFile` (necesario para que IDE0005 se reporte); `.editorconfig` con namespaces de archivo | `5124be0` |
| E1, E6 | Una entidad, excepción, grupo de constantes y conjunto de reglas por archivo; `CashOperation`, `CashOperationGuard`, `SessionTerminator`, `AttentionAppService`… en archivos propios | `f84d89f`, `c4a196f` |
| E2 | DTO en `Application/Dtos/<Módulo>/`, un tipo por archivo | `5e67707` |
| E3, E4, E5 | Un controlador, una configuración EF y un servicio de infraestructura por archivo (Security, Email, Files, Time) | `5dbdf94`, `3c6de9a` |
| — | Pruebas: una clase por archivo (siguen siendo 76) | `4197aaa` |
| E7 | `SaveUniqueAsync` / `SaveConcurrentAsync` / `row.Value(...)` en un solo sitio | `513190e` |
| E9, E10 | `FieldLengths`, `BusinessLimits`, `SecurityPolicy`, `Roles.CashierOrAdmin`, `BulkFile.MaxSizeBytes`, `WorkFactor` | `382574a` |

Verificación de no regresión: build sin errores y 76/76 tras **cada** commit (cada etapa compila por sí sola);
`swagger.json` de `v1.0-evaluacion` y de la rama byte a byte idénticos (sha256 `933bda84…`, 56 rutas, 85 operaciones,
49 esquemas — `docs/evidence/phase2/openapi-diff.txt`); `dotnet ef migrations has-pending-model-changes` → «No changes»,
con control negativo (cambiar una longitud a 51 sí lo detecta).

**Frontend (F2, F3, F4, F5 y parte de F1).**

| Hallazgo | Cambio | Commit |
|---|---|---|
| F2, F1 | Cada componente en su carpeta con `.ts/.html/.scss`; `ConfirmService` y utilidades compartidas extraídas | `64329ae`, `9515616` |
| F1 | `AuthShellComponent` con `<ng-content>` sustituye la concatenación de cadenas de plantilla; chunk de auth 22,29 → 12,87 kB; capturas v1/v2 idénticas byte a byte (3 pantallas × 2 tamaños) | `eac07c9` |
| F5 | `core/constants/statuses.ts` tipado; `statusId` de los modelos tipado; `StatusBadge` con mapa de tonos | `ff2b2c1` |
| F3 | `Loadable<T>` + `<app-load-state>`: esqueleto en la primera carga, error con «Reintentar» si falla, datos conservados si falla una recarga, `reset()` al cambiar de registro. Aplicado a las 12 pantallas con cargas (usuarios, cajas, servicios, catálogos, cajas y usuarios del gestor, turnos, inicio, clientes y su ficha, dashboard, caja) | `4758857`, `4ec3494`, `a0fe7af`, `03ced6d` |
| C1 (parcial, UI) | `Submission`: una operación de caja a la vez y botones deshabilitados mientras corre | `03ced6d` |
| — | Único `any` de producción (`ERROR_MESSAGES`) tipado | `566006c` |

Evidencia medida en navegador (Chrome vía Playwright, `dist` servido con la API simulada,
scripts en `docs/evidence/phase2/load-state/`):

- API respondiendo 503: las 12 pantallas muestran el aviso con «Reintentar» y ningún esqueleto; al reintentar con la API
  recuperada el aviso desaparece. En v1 la misma situación dejaba el esqueleto indefinidamente.
- Doble envío de «Abrir caja» con la API retrasada 800 ms (`doubleclick-results.txt`):

  | Versión | Dos clics de ratón | Dos Enter con el botón enfocado |
  |---|---|---|
  | v1 | 1 POST (el overlay global de carga intercepta el segundo clic) | **2 POST** |
  | v2 | 1 POST | 1 POST |

  Es decir, el riesgo en v1 existía por teclado, no por ratón. La protección real frente a reintentos de red es la
  idempotencia en el servidor (fase 6); la guarda de la UI no la sustituye.

Tamaño del bundle inicial: 785,41 kB → 787,03 kB (+1,6 kB sin comprimir, 157,35 → 157,56 kB transferidos), por
`Loadable`, `Submission` y `LoadState` en el módulo compartido.

### 9.2 Pendientes trasladados y notas de la fase 2

- **F4 (suscripciones):** revisado caso por caso. Las peticiones de carga pasan por `Loadable` y las operaciones de caja
  por `Submission`, que se liberan al destruirse el componente; el `interval` de la cola ya se cancelaba en
  `ngOnDestroy`. Los `valueChanges.subscribe` son sobre formularios del propio componente (formulario y suscripción se
  liberan juntos), por lo que no se modifican. Las demás mutaciones son peticiones HTTP de una sola emisión.
- **E8** (detección de unicidad por texto) → fase 3 con D-1 (`IDbErrorTranslator`, números 2601/2627); la ruta 409
  no la ejercitan las pruebas InMemory, se cubrirá con Testcontainers (D-7).
- **F1** (descomposición de `cash-process` y del dashboard), **F6** (el dashboard sigue descargando todos los turnos y
  pagos) y **F7** (fachadas por feature) → fases 6 y 7. En `cash-process`, los catálogos de los desplegables
  (servicios y formas de pago) aún no muestran error propio si fallan (solo el aviso global del interceptor).
- **S3** (`Microsoft.Bcl.Cryptography` 10.0.2, aviso NU1903 visible en el build desde que se activó la
  documentación XML) → fase 4.
- **Entorno de pruebas del frontend:** `ng test` desde Git Bash falla con «failed to find the runner» porque la ruta
  llega con la unidad en minúscula (`c:`); desde PowerShell (`C:\…`) funciona. Es un problema del entorno local, no del
  código; se documentará en `docs/TESTING.md` (fase 10).

### 9.3 Fase 3 — qué se hizo y cómo se verificó

| Hallazgo | Cambio | Verificación |
|---|---|---|
| A1, E8 (D-1) | `IAppDbContext.BeginTransactionAsync()` → `IAppTransaction`; `AppDbContext.SaveChangesAsync` traduce `SqlException` 2601/2627 a `UniqueConstraintViolationException`; fuera la detección por texto; Application sin `EntityFrameworkCore.Relational` (`582c0ff`, ADR 0001) | 6 pruebas del clasificador por número de error, incluida una excepción con el texto «UNIQUE» que ya **no** se toma como duplicado |
| A5 | 7 reglas de arquitectura con NetArchTest (`c682302`) | Prueba negativa: dos infracciones inyectadas (controlador con `AppDbContext`, servicio con `IDbContextTransaction`) detectadas por nombre de tipo; `docs/evidence/phase3/architecture-negative-test.txt` |
| A2 | Transiciones de estado en `Turn`, `User` y `Contract`; los servicios delegan (`7f22140`, ADR 0002) | Las 89 pruebas previas pasan sin cambios; 11 pruebas de dominio sin base de datos; regla IL (Mono.Cecil) con prueba negativa (`encapsulation-negative-test.txt`) |
| A3 | Objetos de valor `Money`, `EmailAddress`, `Identification`, `TurnCode`; las reglas existentes delegan en ellos (`34812f5`) | 14 pruebas (redondeo al par, límites, normalización, igualdad por valor); `has-pending-model-changes` → sin cambios (`ef-model-check.txt`) |
| A6 | Pruebas que fijan los ids de rol y los códigos de estado a los catálogos sembrados (`34ce009`) | 2 pruebas |

Documentación: `docs/ARCHITECTURE.md` (capas, reglas, puertos y ejemplos de POO/SOLID con su ubicación),
`docs/adr/0001-persistence-ports.md`, `docs/adr/0002-domain-behaviour-and-value-objects.md`.

Contrato: `swagger.json` regenerado desde la rama, idéntico byte a byte a `v1.0-evaluacion` (`openapi-check.txt`).

**Cambios de comportamiento deliberados (mínimos, documentados en ADR 0002):**
- El precio de un servicio se valida ya redondeado, como el monto de un pago. Antes, un precio entre 99 999 999,00 y
  99 999 999,005 se rechazaba; ahora se acepta, porque se almacena como 99 999 999,00.
- `TurnRules.IsValidDescription("AC0000")` pasa a ser falso. Ese código nunca se genera y nadie lo usaba fuera de las
  pruebas.

### 9.4 Desviaciones del plan y pendientes de la fase 3

- **Conversores EF para los objetos de valor (previstos en la tabla de fases): no se aplicaron.** Las búsquedas usan
  `Contains` sobre la identificación y el correo, que EF no traduce sobre una propiedad convertida, y esas columnas
  tienen índices únicos. Los objetos de valor validan y normalizan en la entrada; las columnas siguen siendo
  primitivas (ADR 0002).
- **Setters públicos en las entidades:** la encapsulación la garantiza la regla IL sobre Application, no el
  compilador (ADR 0002).
- **A4** (servicios grandes): la carga masiva sale de `UserAppService`/`ClientAppService` en la fase 5.
- **Middleware de excepciones con `switch`:** se revisará con `ProblemDetails` en la fase 4.
- La ruta 409 por unicidad sigue sin ejercitarse contra SQL Server real: Testcontainers (D-7), fase 9 o antes si se
  necesita en la fase 5.

### 9.5 Fase 4 — qué se hizo y cómo se verificó

D-7 (Testcontainers) se adelantó desde la fase 9: sin SQL Server real no se podían verificar el rate limiting, el
trigger de auditoría ni la concurrencia de la rotación de tokens. Las pruebas de integración levantan la API completa
(`WebApplicationFactory`, perfil Production, migraciones y procedimientos almacenados) sobre
`mcr.microsoft.com/mssql/server:2022-latest`, con credenciales aleatorias por ejecución.

| Hallazgo | Cambio | Verificación |
|---|---|---|
| S3 | `Microsoft.Bcl.Cryptography` 10.0.16 e imagen `aspnet:10.0.16`. La 10.0.15 seguía afectada por CVE-2026-128145 (`822c592`) | `dotnet list package --vulnerable` sin resultados; `s3-vulnerability.txt` |
| D-7 | Proyecto `InternetCash.IntegrationTests` (`9f803c7`) | `SmokeTests` |
| S8, errores | Problem Details (RFC 9457) con `code` estable y `correlationId`; logs JSON con el id en el ámbito; Swagger solo en Development (S4) (`5f70fd2`, ADR 0005) | `ErrorContractTests`: 8 pruebas, incluida una excepción con una cadena de conexión en el mensaje que no llega al cliente en ningún entorno |
| S2, S7 | Rate limiting: login 10/min por IP, recuperación 5/15 min por IP, cargas masivas 5/min por usuario y respuesta 429 con `Retry-After`. `ForwardedHeaders` solo desde proxies configurados. Health checks `/health/live` y `/health/ready` (`97fee34`) | `RateLimitingTests`: 5 pruebas, incluida una cabecera `X-Forwarded-For` falsificada que no evade el límite. `HealthTests` |
| Autorización | `AuthorizationMatrixTests` recorre todos los endpoints por reflexión con anónimo y los 3 roles. Un endpoint nuevo entra solo; uno anónimo que no esté en la lista fija hace fallar la prueba | 87 endpoints; `authorization-matrix.txt` |
| S5, S11 | La recuperación de contraseña valida y encola, y responde sin esperar a la base de datos ni al SMTP. El correo sale de una cola en segundo plano con reintentos. Las direcciones aparecen enmascaradas en los logs (`8a4c4d2`) | Diferencia de tiempo entre correo existente e inexistente: antes 4,9 ms frente a 27,5 ms, después 0,5 ms frente a 0,5 ms (`s5-timing.txt`; medición local con Mailpit). Correo real recibido y enlace usado de extremo a extremo |
| S6 | Auditoría de solo inserción en la misma transacción que el cambio (`06a0643`, ADR 0004) | `AuditTrailTests`: 9 pruebas, incluida una prueba negativa de atomicidad (`s6-audit.txt`) |
| S1 (D-2) | Token de acceso de 15 min en memoria y token de refresco rotatorio en cookie `HttpOnly; Secure; SameSite=Strict` con detección de reutilización (`166d05d`, `6c00a22`, ADR 0003) | `RefreshTokenTests` (8) y `auth-session.spec.ts` (7). Chrome contra la API real: 12/12, y una prueba negativa sin Web Locks en la que las dos pestañas pierden la sesión (`d2-browser/`) |

Contrato (`openapi-check.txt`):

- Las 85 operaciones de v1 siguen sin cambios en el documento.
- Se añaden `GET /api/audit` y `POST /api/auth/refresh`.
- Hay dos cambios incompatibles que el documento no refleja, porque v1 no declaraba esquemas de error:
  - el cuerpo de error usa `detail` en lugar de `message`;
  - el token de acceso dura 15 minutos.

  Para el primer cambio, el frontend, Postman y los scripts de `audit/` se adaptaron en el mismo commit. Para el
  segundo, la colección de Postman incluye «Renovar sesión (refresh)»: Newman conserva la cookie y la carpeta
  «01 Auth - Login» pasa con 8 peticiones y 16 aserciones (`postman-auth-folder.txt`). La colección completa se
  ejecutará en la fase 9.

### 9.6 Limitaciones y pendientes de la fase 4

- **Colas en memoria** (correo y solicitudes de recuperación): si la API se reinicia, se pierden las pendientes. El
  usuario puede volver a pedir el enlace. La cola persistente de la fase 5 (D-4) podrá absorberlas si hace falta.
- **Medición de tiempos de S5:** local y con Mailpit, no contra un SMTP real con latencia de red. La garantía viene
  del diseño: la respuesta no espera a ninguna operación que dependa de si el correo existe.
- **`docker-compose.yml`** confía en `172.16.0.0/12` como red del proxy (`TRUSTED_PROXY_NETWORK`). En otro
  despliegue debe ajustarse a la red real de nginx.
- **Sin prueba de `/health/ready` con la base de datos caída** (solo el caso sano). Se añadirá en la fase 9.
- **Auditoría:**
  - no registra los intentos con un usuario inexistente;
  - las cargas masivas escriben un registro por fila (pendiente de medir en la fase 5);
  - no hay retención;
  - el trigger depende de que el usuario de la aplicación no tenga permisos de DDL (fase 10).
- **D-2:**
  - `refreshtoken` crece sin limpieza (mantenimiento en la fase 10);
  - fuera de `localhost` hace falta HTTPS;
  - la caducidad real de 15 min en el navegador está cubierta por pruebas unitarias, no esperada en tiempo real.
- **Pendiente de ejecución:**
  - `audit/e2e/e2e-walkthrough.mjs` se adaptó a D-2 (sesión en cookie y token obtenido con el mismo Web Lock), pero
    no se ha ejecutado: necesita el stack completo con Mailpit y se ejecutará en la fase 9;
  - los scripts de evidencia de la fase 2 (`loadfail.mjs`, `doubleclick.mjs`) simulan la sesión de v1 en
    `localStorage` y ya no reproducen sobre el código actual. Se conservan como evidencia histórica.
- **nginx:** la ruta `/swagger/` solo responde cuando la API está en Development. Se revisará con el resto de nginx en
  la fase 10.

### 9.7 Fase 5 — qué se hizo y cómo se verificó

Las decisiones D-3 y D-4 se aplicaron como estaban aprobadas (ADR 0006). La guía de uso, los límites y las mediciones
completas están en `docs/BULK_IMPORTS.md`.

Antes de cambiar nada se midió v1 con los mismos archivos que después (`docs/evidence/phase5/before.jsonl`):

- confirma B1: 10 000 filas responden 200 con 5000 procesadas;
- con 50 000 filas, un 400 genérico sin mencionar el tamaño;
- 105 ms de BCrypt por usuario;
- 252 MB de pico para un XLSX de 30 000 filas.

| Hallazgo | Cambio | Verificación |
|---|---|---|
| B1, B4, B7 | Lector en streaming: CSV línea a línea y XLSX con SAX de Open XML, sin ClosedXML. Firma del archivo, límites de descompresión y números de fila reales. Sin truncamiento: más de `MaxRows` hace fallar el trabajo sin crear nada (`610cdaa`, `ce0683b`) | `SpreadsheetReaderTests` (9); `ImportTests.A_file_over_the_row_limit_fails_whole_without_creating_any_row` |
| B2, B6 (D-4) | `importjob` como cola persistente (`UPDLOCK, READPAST`), N workers, lotes transaccionales con reanudación, idempotencia por SHA-256, errores paginados y CSV. Respuesta `202` con `Location` (`ce0683b`) | `ImportTests`: 11 pruebas sobre SQL Server real. Incluyen un fallo transitorio inyectado en el tercer lote, que se reanuda sin duplicar filas, y un trabajo abandonado por una instancia «caída» que otra instancia retoma con la misma base y el mismo almacén |
| B3 | Una consulta de duplicados por lote y tipo de clave, no por fila | Medido: 100 000 clientes en 21,5 s |
| B5 | Si hay un conflicto de unicidad concurrente, se repite el lote en lugar de descartar el archivo | `ImportTests.Concurrent_uploads_with_overlapping_rows_create_each_client_once`: 3 archivos con 300 filas en común y 3 workers; cada cliente se crea una vez |
| B8 (D-3) | Sin contraseñas en el archivo: se rechaza la columna; el usuario se crea sin contraseña (`!`) y recibe una invitación con token de un solo uso (solo se guarda el hash; 72 h; reintentos con espera) | `UserImportTests` (3) con Mailpit real: llega el correo, se establece la contraseña y se inicia sesión. Sin contraseña, el login da 401 (no 500), también con la propia marca `!`. Un gestor crea usuarios pendientes |
| Errores claros | Más de 50 MB → `413 payload_too_large` con el límite en el mensaje; nginx admite 51 MB solo en las rutas de carga y el resto sigue en 10 MB (`9b54a49`) | `ImportTests.A_file_over_50_MB_is_rejected_with_413_and_a_clear_message`; `nginx -t` |
| Trazabilidad | Auditoría por fila a nombre de quien subió el archivo, con `correlationId = import-{id}`, y eventos `import.*` | Asertos en `ImportTests` (actor, correlación y evento `import.completed`) |
| UI | Progreso cada segundo sin el indicador global de carga, barra accesible, errores paginados, descarga en CSV, plantillas de usuario sin contraseña y límite de 50 MB en el cliente (`f4aa53f`) | `bulk-upload.component.spec.ts` (7); build de producción |

**Fallo encontrado al ejecutar la colección de Postman (`c928be4`).** Al subir el archivo, las cabeceras se validaban
sin normalizar; las filas sí se normalizaban. Esto tenía dos efectos:

- un archivo de usuarios con la columna «Contraseña» o «PASSWORD» no se rechazaba y se guardaba con las contraseñas
  en claro hasta procesarse, lo que anulaba D-3;
- `clientes.xlsx`, con cabeceras como «Nombres», se rechazaba por «faltan columnas».

Las pruebas no lo vieron por dos motivos: la prueba de CSV normalizaba a mano antes de comparar y las de integración
usaban cabeceras en minúsculas. Ahora `ReadHeaders` normaliza y la columna prohibida se busca por contenido. La
prueba unitaria nueva falló antes de la corrección, y el rechazo se prueba con 4 variantes de cabecera.

Resultados:

- **Backend:** unitarias 132 (una eliminada y una añadida, ver más abajo) e integración 39 → 56, todas en verde; 0
  advertencias.
- **Postman:** Newman con la colección completa, 183 peticiones y 257 aserciones sin fallos (`newman-full.txt`).
  Requiere elevar el límite de login en el entorno de prueba: la colección hace más de 10 inicios de sesión por minuto
  desde la misma IP.
- **Frontend:** 44 → 51 pruebas en verde.

Mediciones (detalle en `BULK_IMPORTS.md`):

| Carga | v1 | v2 |
|---|---|---|
| Usuarios, 1000 | 105 s | 1,1 s |
| Usuarios, 5000 | 523 s | 2,1 s |
| Clientes CSV, 100 000 | 400 genérico | 21,5 s, completo |
| XLSX, 30 000 | Pico 252 MB y 5000 filas | Pico 138 MB y 30 000 filas |

La respuesta HTTP tarda entre 0,04 y 0,2 s con cualquier tamaño.

**Prueba eliminada.** Se eliminó `UserServiceTests.Bulk_csv_creates_valid_rows_and_reports_errors`:

- probaba el camino síncrono y el formato con contraseña, que D-3 y D-4 retiran por decisión aprobada, no para ocultar
  un fallo;
- su intención (crear las filas válidas e informar los errores por fila) la cubren ahora, contra SQL Server,
  `ImportTests.A_client_file_is_processed_in_background_batches_with_row_level_errors_and_audit` y
  `UserImportTests.Imported_users_have_no_password_and_set_it_from_the_invitation_email`.

**Contrato.** Ver `docs/evidence/phase5/openapi-check.txt`.

- Las respuestas de `POST /api/{users,clients}/bulk` cambian de `BulkResult` (200) a `ImportJobDto` (202, o 200 si el
  archivo se repite).
- Se añaden 4 operaciones `GET /api/imports…`.
- El frontend, Postman (muestras sin contraseña, peticiones de estado y de CSV de errores), `audit/endpoint-audit.mjs`
  (matriz con los endpoints de las fases 4 y 5) y `audit/e2e/e2e-walkthrough.mjs` se adaptaron.

### 9.8 Limitaciones y pendientes de la fase 5

- **Una sola instancia de la API.**
  - El directorio `Imports:StoragePath` es local, en el volumen `importdata`.
  - La cola en SQL Server ya admite varias instancias, pero el archivo tendría que estar en almacenamiento compartido.
- **Auditoría por fila:** su coste no se aisló en las mediciones. Se mantiene porque el rendimiento total (unas
  4 700 filas por segundo con auditoría) cumple holgadamente. Si hiciera falta, se resumiría por lote.
- **Mediciones:** una repetición por tamaño, en un solo equipo, sin nginx y con SQL Server local. En el caso de 30 000
  filas XLSX, el generador de datos repitió el prefijo de una carga anterior (explicado en `BULK_IMPORTS.md`).
- **Invitaciones:**
  - dependen del SMTP;
  - no hay pantalla para reenviarlas: si el enlace caduca, la persona usa «olvidé mi contraseña»;
  - un usuario pendiente de aprobación recibe la invitación pero no puede entrar hasta que lo aprueben.
- **Mantenimiento:** `importjob` e `importjoberror` crecen sin retención; se revisará en la fase 10 junto con
  `refreshtoken`.
- **Pendientes de ejecución:** `audit/endpoint-audit.mjs` (ya incluye los endpoints de las fases 4 y 5) y
  `e2e-walkthrough.mjs` (pendiente desde la fase 4) se ejecutarán contra el stack completo en la fase 9.
- **Frontend:** no hay un listado de cargas anteriores. `GET /api/imports` existe, pero la pantalla solo muestra la
  carga en curso. Se evaluará en la fase 8.

### 9.9 Fase 6 — qué se hizo y cómo se verificó

Decisiones y alternativas descartadas: ADR 0007. Las mediciones se hicieron siempre antes y después, sobre la misma base
de volumen (`docs/evidence/phase6/seed-volume.sql`: 100 000 clientes y contratos, 300 000 pagos, 200 000 turnos,
150 000 atenciones y 2003 usuarios). La API corrió en contenedor con 2 CPU y 1 GB, en Production. Para cada endpoint,
k6 con 4 usuarios virtuales durante 15 s.

| Hallazgo | Cambio | Verificación |
|---|---|---|
| P1 (D-5) | Seis listados paginados en el servidor (`{items,page,pageSize,totalCount}`, 20 por defecto, máximo 100, orden estable) (`0f664cb`). El frontend usa `serverPage()`; filtros y búsqueda van al servidor; `allPages()` carga listas acotadas y falla en vez de truncar (`acaf56f`) | `ListingTests` (17, SQL Server real); `server-page.spec.ts` (8); recorrido en Chrome con 100 000 clientes (`ui-check.json`, 9/9) |
| P2 | Búsqueda de clientes: prefijo de identificación si son dígitos; columna persistida `UPPER(...) COLLATE BIN2` si es texto (misma semántica: sin distinguir mayúsculas, con tildes). Índices por fecha y por apellido/nombre; este último cubre `searchtext` (`0f664cb`, `33d3ecd`) | k6: búsqueda por nombre 262 → 27,5 ms; teoría de búsqueda en `ListingTests` (tildes, mayúsculas, prefijo, eliminados) |
| Dashboard | Consultas agrupadas en lugar de subconsultas por fila y `daily` agregado en el servidor; el frontend ya no descarga turnos ni pagos (`e0ff375`) | Salida comparada campo a campo con la implementación anterior en tres rangos; frontera de día local probada en `ListingTests`; k6: 1010 → 109 ms |
| P3, P4 | **Sin cambios**: `cashes` y `auth/me` miden 1,4–1,6 ms | k6 `before.json` |
| C1 | `Idempotency-Key` por cajero con hash del contenido: reintento → 200 con el mismo pago; otro contenido → 409 `idempotency_key_reused`; clave inválida o vacía → 400. Comprobación antes y dentro del bloqueo de caja, más índice único filtrado (`2348d2c`); el frontend reutiliza la clave al reintentar el mismo cobro (`03e26b5`) | `PaymentIdempotencyTests` (9): 8 envíos simultáneos con una clave → un pago; reintento tras finalizar el turno; `CashFlowTests` (clave vacía o múltiple); Newman; curl contra Kestrel (cabecera vacía → 400) |
| C2 | `POST /api/payments/{id}/void {reason}` (admin) registra usuario, fecha y motivo; `includeVoided` para consultarlos; se elimina el `DELETE` sin motivo (`2348d2c`) | `PaymentIdempotencyTests.Voiding_…` (motivo, 403 al cajero, 405 al DELETE, 409 al repetir, fuera de los indicadores); prueba de dominio de `Payment.Void` |
| C3 | Los 5 escenarios de `concurrency-check.mjs` pasan a xUnit sobre SQL Server real (`3e66602`) | `ConcurrencyTests` (6), en CI |
| C4 | Sin reintento automático en el servidor; la víctima de un interbloqueo recibe 503 `transient_failure` con `Retry-After: 1` (`a4308df`) | Carga de escritura (`write-mix-6.json`, `write-mix-12.json`): unos 5 250 ciclos de caja, 0 interbloqueos (`system_health`) y 0 respuestas 5xx; `DeadlockTests` provoca un 1205 real |
| C5 | RCSI documentado: lo activa el `CREATE DATABASE` de EF; la corrección no depende de él | `ConcurrencyTests.Databases_created_by_the_migrations_use_read_committed_snapshot` |

Mediciones de lectura (p50, `docs/evidence/phase6/k6/compare.txt`):

| Endpoint | Antes | Después | Respuesta |
|---|---|---|---|
| `GET /api/clients` | 629 ms | 9,4 ms | 31,5 MB → 6 KB |
| `GET /api/clients?search=Mora` | 262 ms | 27,5 ms | 1,6 MB → 6 KB |
| `GET /api/contracts` | 905 ms | 9,0 ms | 46,5 MB → 9 KB |
| `GET /api/payments` | 1368 ms (p95 6,6 s) | 17,2 ms | 80 MB → 6 KB |
| `GET /api/attentions` | 938 ms | 12,2 ms | 52 MB → 7 KB |
| `GET /api/turns` | 1271 ms | 15,1 ms | 77,5 MB → 8 KB |
| `GET /api/dashboard/operations` | 1010 ms | 109 ms | igual |

La medición intermedia `paged-noindex.json` muestra por qué hicieron falta los índices: solo con paginar, la búsqueda
por nombre empeoró de 262 a 475 ms, porque el total y el orden recorrían la tabla. Con la columna de búsqueda bajó a
108 ms. El índice de cobertura la dejó en 27,5 ms: el plan mostraba una búsqueda de clave por fila (61 → 8 ms en SQL).

**Errores encontrados al ejecutar.**

- Newman detectó que la comprobación de forma paginada se añadió también a tres peticiones que esperan 403. Se corrigió
  en `0d4db8b`.
- La lectura del correo de recuperación en Postman fallaba de forma intermitente. El correo se envía en segundo plano
  desde la fase 4, y la colección lo consultaba 25 ms después. Ahora espera hasta que llega.
- En TestServer, una `Idempotency-Key` vacía no llega a la API: se descarta la cabecera. Esa variante se prueba en el
  servicio y con curl contra Kestrel.
- La primera carga de escritura asignó por error dos usuarios virtuales al mismo cajero (`write-mix-6-shared-cashier.json`).
  La API respondió 400 limpios, sin 5xx. Se corrigió el script y se repitió.

Resultados:

- **Backend:** 0 advertencias. Unitarias 136 e integración 89, todas en verde.
- **Frontend:** 62 pruebas en verde y build de producción correcto.
- **Postman:** 191 peticiones y 277 aserciones sin fallos (`newman-full.txt`).
- **Contrato:** `openapi-check.txt`. Cambian de forma incompatible los seis listados y la anulación de pagos.

### 9.10 Limitaciones y pendientes de la fase 6

- **Idempotencia opcional:** un cliente de la API que no envíe `Idempotency-Key` puede duplicar un pago. El frontend
  siempre la envía. Hacerla obligatoria es un cambio incompatible que se puede decidir más adelante.
- **Ficha del cliente:** muestra los 100 pagos más recientes y lo advierte si hay más. El total mostrado corresponde
  a esos pagos.
- **Mediciones:**
  - una repetición por escenario, en un solo equipo y sin nginx;
  - en la medición final, `turns_today_cashier` devolvió una página vacía porque la base se restauró días después
    de sembrarla; esa fila no es comparable;
  - con 12 cajeros, el ciclo de caja sube de 184 a 484 ms (p50) porque la API satura sus 2 CPU, no por bloqueos.
- **Newman:** debe ejecutarse con `baseUrl` en `localhost`, porque la cookie de refresco es `Secure`, y con el límite
  de inicios de sesión elevado.
- **Pendiente de ejecutar:** `audit/endpoint-audit.mjs` ya está adaptado y se ejecutará con el stack completo en la
  fase 9.
- **UX (fase 7):** la tarjeta «Recaudación» del dashboard recorta importes grandes (por ejemplo, «$492.986,0»). Resuelto en la fase 7 (`30b34ee`).
- **`concurrency-check.mjs`** se conserva: los informes anteriores lo citan y sirve contra un entorno desplegado.
  CI cubre sus escenarios.

### 9.11 Fase 7 — qué se hizo y cómo se verificó

Decisiones y alternativas descartadas: ADR 0008. Todas las comprobaciones en navegador se hicieron con Chrome contra
la API de la fase 6 en contenedor, sobre la base de volumen. Los guiones de `audit/a11y/` reciben las credenciales por
variables de entorno.

| Hallazgo | Cambio | Verificación |
|---|---|---|
| D-6 | El schematic oficial convirtió, con un commit cada parte, los componentes compartidos, las seis funcionalidades y el layout (`4c421f0`…`29761b6`). Después, `bootstrapApplication` (`337db1b`) y archivos de rutas en lugar de módulos (`e7bc976`). No queda ningún NgModule | Build, `tsc` y Vitest después de cada paso. Las 13 pantallas de los 3 perfiles cargan con su título y sin errores de consola (`standalone-routes.txt`). Bundle inicial 797,45 → 700,60 kB (`bundle-size.txt`) |
| F1, F7 | `cash-process` (346 líneas) pasa a dos fachadas y cuatro componentes (`d9f7dc0`): `CashDeskFacade` (caja, cola, cliente, contratos, historial y catálogos) y `CashOperationsFacade` (las seis operaciones), más cola, cliente, operaciones y columna lateral. `admin` y `manager` ya estaban divididos desde la fase 2 (el mayor, 129 líneas) | 22 pruebas nuevas de fachadas y componentes. La prueba del refresco de la cola falla si se quita su cancelación (comprobado). Recorrido completo en Chrome, 12/12 (`cash-flow.txt`): turno creado por el gestor; cliente nuevo registrado desde la búsqueda; contratación; pago con `Idempotency-Key`; atención registrada con el teclado; cierre del turno y de la caja |
| F3, F4 | Un patrón por flujo (`4cd2fcb`): cargas con `Loadable`, operaciones con `submission()` y flujos con `takeUntilDestroyed`/`toSignal`. Los catálogos de turnos y de caja muestran un aviso con reintento si fallan | `subscribe` directos: 52 → 14, todos con rama de error o ligados al ciclo de vida. Pruebas de doble envío, de errores del servidor en el campo y de reintento de catálogos |
| Guarda | `npm run check:arch` (`f1d0413`) comprueba: componentes de más de 250 líneas, `any`, NgModules y suscripciones sin error | 78 incumplimientos con el código de la fase 6; 0 con el actual |
| F5 | Los últimos códigos de estado escritos en una plantilla pasan a `UserStatus` (`98ac04b`). Los estados de importación son una unión de tipos que el compilador comprueba | `grep` sin literales de estado fuera de `core/constants` |
| F8 | 12 → 21 archivos de prueba | 92 pruebas en verde |
| F9 | Un archivo por cliente HTTP (`core/api/`, 13) y por servicio de núcleo (`35b58cd`). El código se movió sin cambios | Build, pruebas y recorridos en navegador |
| Accesibilidad | Contraste AA del texto secundario, la etiqueta superior y los grupos del menú (`1ca0d22`). `scroll-padding-top` evita que la barra superior fija tape el foco (WCAG 2.2, 2.4.11). Pestañas de operaciones con el patrón WAI-ARIA (flechas, Inicio y Fin, `tabindex` itinerante, `aria-controls`). La ficha del cliente como lista de definiciones. Botones con nombre accesible («Llamar el turno AC0001», «Abrir Caja 1»). Solo los avisos de error usan `role="alert"` (`74a6e0a`) | Lighthouse con sesión real de cajero (`audit/a11y/a11y.mjs`): login, inicio, caja y caja en operación pasan de 100/96/96/96 a 100/100/100/100 (`lighthouse/before`, `lighthouse/after`). Teclado en las pestañas probado en Vitest y en Chrome |

**Errores encontrados al ejecutar.**

- **Formularios que perdían lo escrito.** `ClientFormComponent` y `UserFormComponent` reiniciaban el formulario
  cuando cambiaba cualquier entrada, también `busy`. Al guardar se vaciaban, y un error del servidor (identificación,
  usuario o correo duplicado) quedaba sobre un formulario vacío. Las pruebas reprodujeron el fallo antes de
  corregirlo (`9345047`).
- **`registerLocaleData` eliminado por la migración.** El schematic `standalone-bootstrap` quitó la llamada de
  `app-module.ts`, de la que dependen los pipes de moneda y fecha en `es-EC`. Se restauró en `main.ts`.
- **Diseño roto por la división.** Los elementos anfitriones de los componentes hijos rompían dos reglas de la
  rejilla de caja: la cola ya no ocupaba dos filas y los contratos y el historial quedaban pegados. Se detectó en las
  capturas del recorrido y se corrigió con clases en el anfitrión.
- **Clics que no llegaban a «Finalizar turno».** En el recorrido, la barra superior fija tapaba el botón tras el
  desplazamiento. Se midió con `elementFromPoint` y llevó a añadir `scroll-padding-top`.
- **Avisos que tapaban acciones.** Se midió también la posición de los avisos (`toast-overlap.txt`). Tres avisos
  arriba a la derecha tapaban «Cerrar sesión» en las 9 pantallas y la acción principal de la cabecera en 4. Abajo al
  centro, a 1366 px, solo tapan las acciones de fila de un catálogo y dos campos del formulario de cliente.
- **Importe cortado en «Recaudación».** El importe se cortaba en 4 de 5 anchos. Ahora se ve completo en todos,
  también uno de 13 caracteres (`kpi-fit.txt`, `30b34ee`). Un primer intento reducía también las demás tarjetas a
  17 px; la captura lo mostró y se limitó a la tarjeta destacada.
- **Mensajes de commit.** Dos de mis mensajes tenían cifras mal contadas (pruebas nuevas, pantallas afectadas). Se
  corrigieron antes de seguir, sin publicar.
- **Fin de línea.** Siete archivos nuevos se escribieron con CRLF en un repositorio LF. Se normalizaron en un commit
  aparte (`d1a88a7`).

Resultados:

- **Frontend:** 92 pruebas en 21 archivos, todas en verde. `tsc` sin errores (aplicación y pruebas). Build de
  producción correcto. `check:arch` sin incumplimientos.
- **Navegador:** 13/13 rutas sin errores; recorrido de caja 12/12, repetido varias veces; Lighthouse 100 en las cuatro
  páginas.
- **Backend:** sin cambios en esta fase.

### 9.12 Limitaciones y pendientes de la fase 7

- **Accesibilidad:**
  - Lighthouse solo cubre las comprobaciones automáticas;
  - no se probó con lector de pantalla;
  - el teclado solo se verificó en las pestañas de operaciones y en el flujo de caja;
  - las pantallas de administración y gestión no se auditaron con Lighthouse (el criterio pide login, inicio y caja).
- **Avisos en móvil (390 px):** tres avisos apilados tapan controles en cualquier posición. Se pueden cerrar y
  desaparecen a los 5 s; no se encontró una posición sin coste.
- **Estilos en línea:** quedan 18 `style="…"` en plantillas (anchos de columna, tamaños de avatar). Son
  cosméticos y no afectan a los criterios.
- **Guarda de arquitectura:** es heurística (texto y expresiones regulares). Se ejecutará en CI en la fase 10.
- **Tiempos de espera tras editar:** dos ejecuciones de `routes.mjs` justo después de cambiar archivos excedieron la
  espera del inicio de sesión mientras el servidor de desarrollo recompilaba. Repetidas sin cambios, pasaron.
- **Cambio incompatible interno:** `SharedModule` y los módulos de funcionalidad ya no existen. No afecta a la API ni
  a los usuarios.

### 9.13 Fase 8 — qué se hizo y cómo se verificó

Las decisiones de diseño y las alternativas descartadas están en el ADR 0009. Las pruebas E2E se ejecutaron en Chrome
contra la API publicada en Release, en contenedor, sobre la base de volumen de la fase 6. Las cuatro migraciones de la
fase se aplicaron al arrancar. Evidencias en `docs/evidence/phase8/`.

| Funcionalidad | Cambio | Pruebas de backend | Prueba E2E |
|---|---|---|---|
| Arqueo de caja (`9207cf0`, `feat!`) | Fondo inicial al abrir. Cierre con efectivo contado: el esperado (fondo + efectivo no anulado de la sesión) se congela al cerrar. Observación obligatoria si hay diferencia. El pago guarda su sesión de caja (FK y migración con asociación de los pagos existentes). Pantalla «Arqueos de caja» (administrador y gestor) | 9 unitarias de `CashSession` y 7 de integración: esperado, cuadre auditado, diferencia sin observación → 400, anulados que no cuentan y cierre que no cambia después, sesión sin arqueo por logout, fondo validado, pagos que compiten con el cierre | `cash-flow.mjs` 16/16: abre con $20; el arqueo previo calcula $40; con $0,50 de menos exige la observación; cierra como «Con diferencia» (−0,50). Lo verifica también `mvp-features.mjs` desde la pantalla de arqueos |
| Resumen diario (`9d0d651`) | `GET /api/reports/daily-income`: ingresos del día de negocio por caja, cajero y forma de pago; los anulados se informan aparte. Pantalla con indicadores y tablas | 2 de integración: agrupación por caja, cajero y forma de pago; pagos sin sesión agrupados al final; anulados fuera del total; día sin pagos; 403 para el cajero | Muestra los ingresos y los pagos del día |
| Comprobante PDF (`7fc9c41`) | `GET /api/payments/{id}/receipt` (cajero y administrador), A5, generado sin bibliotecas nuevas. Un pago anulado conserva su comprobante, marcado «ANULADO» con el motivo. Cada emisión se audita. Botón tras cobrar y en la ficha del cliente | 6 casos unitarios leyendo el PDF con PdfPig (datos, anulado, formato de importes, caracteres fuera de WinAnsi) y 2 de integración (descarga, 403/404, auditoría, anulado) | El navegador guarda `comprobante-NNNNNN.pdf` (`%PDF-1.4`, mismo tamaño que la respuesta) tras cobrar y desde el historial |
| Historial del cliente (`90956cd`) | `GET /api/clients/{id}/history`: una consulta `UNION ALL` paginada en SQL con alta, contratos, cambios de servicio, cancelaciones, pagos, anulaciones y atenciones. Línea de tiempo en la ficha | 2 de integración: orden, contenido, paginación, 403/404/400 | La ficha muestra el alta, el contrato, el pago y la atención del recorrido |
| Exportación CSV/XLSX (`dcfcce7`) | `GET /api/reports/payments` y `/turns` (`from`, `to`, `format`), hasta 93 días. Lectura en streaming a un archivo temporal que se borra al cerrar. El CSV está pensado para Excel en español y neutraliza fórmulas; el XLSX lo genera un escritor propio. Se audita cada exportación | 17 casos unitarios: CSV, inyección de fórmulas, XLSX validado con `OpenXmlValidator`, rango y formato. 3 de integración: contenido con anulados, XLSX legible, auditoría, 403/400 | Pagos en XLSX y turnos en CSV desde la pantalla. El XLSX real (1 437 filas, 159 KB) tiene las mismas filas que el CSV de la API para el mismo rango. Rango de más de 93 días rechazado en la interfaz |
| Pantalla de auditoría (`ec1d409`) | `/admin/audit` (solo administrador) sobre `GET /api/audit`: filtros, detalle con el JSON registrado, enlace a todo lo ocurrido sobre la misma entidad. `GET /api/audit/actions`, generado por reflexión desde `AuditActions` | 1 unitaria del catálogo y 1 de integración (catálogo y 401) | Filtra emisiones de comprobante y exportaciones, abre el detalle y sigue la entidad |

Además:

- **Rutas:** 20/20 rutas de los tres perfiles sin errores (`routes.txt`): tres de reportes y una de auditoría
  nuevas.
- **Postman/Newman:** 191 peticiones y 277 aserciones sin fallos con el contrato nuevo de cierre
  (`newman-full.txt`).
- **Contrato HTTP:**
  - 9 operaciones nuevas;
  - `POST /api/cashes/{id}/open` acepta un cuerpo opcional con el fondo;
  - `POST /api/cashes/{id}/close` exige el efectivo contado y devuelve el resumen del arqueo (cambio incompatible
    anunciado en `9207cf0`).
- **Migraciones sobre la base de volumen:**
  - de 300 013 pagos, 13 se asociaron a su sesión;
  - los 300 000 sintéticos de la fase 6 se crearon sin sesiones de caja, y ninguno quedó sin asociar teniendo una
    sesión que lo cubre (consulta en `tests.txt`).

**Errores encontrados al ejecutar.**

- **Descargas vacías desde la fase 5 (`851975c`).**
  - Causa: `UtcDatesInterceptor` recorría cualquier cuerpo de tipo objeto para marcar fechas, y reconstruía los
    `Blob` como `{}`.
  - Alcance: estaba roto desde `f4aa53f` (descarga del CSV de errores de las cargas masivas), y también el
    comprobante y las exportaciones nuevas.
  - Por qué no se vio antes: las pruebas unitarias usan `HttpTestingController` sin los interceptores de la
    aplicación, y el primer recorrido E2E solo comprobaba la respuesta HTTP.
  - Cómo se encontró: al exigir el archivo guardado por el navegador.
  - Antes de dar con la causa se descartaron dos hipótesis con pruebas aisladas: revocar la URL del Blob justo después
    del clic, y una limitación de los contextos aislados de Chrome.
  - Hay una prueba nueva con el interceptor instalado: falló antes de la corrección y pasa después. Los dos
    recorridos ahora comprueban el archivo en disco.
- **Integración colgada unos 20 minutos.** Se había añadido el fondo inicial a `sp_open_cash_session`. Las
  migraciones antiguas vuelven a ejecutar el script actual de procedimientos antes de que exista la columna, así que
  la base de pruebas no llegaba a crearse. Se revirtió el procedimiento y el fondo se asigna desde C#. Queda
  registrado en el ADR 0009 como restricción.
- **Fallos reales encontrados por las pruebas:**
  - `closeCash` no pasaba el manejador de error a `submission()`;
  - el diálogo de apertura usaba `[formControl]` con `ngSubmit` sin `FormGroup`.
- **Expectativas de prueba mal escritas por mí, corregidas tras comprobar el contrato:**
  - el logout responde 200 con mensaje, no 204;
  - una regla de negocio responde 400, no 409;
  - el 1 de enero al 3 de abril son exactamente 93 días;
  - un texto con comillas debe ir entre comillas en CSV;
  - SQL Server devuelve 25.50 con escala 2.
  - En ningún caso se cambió el código para ajustarlo a la prueba ni se relajó lo que la prueba verifica.
- **Entorno:**
  - la primera ejecución E2E falló con un 403 en `/api/auth/refresh`, porque arranqué la API sin el origen
    `localhost:4210` en CORS: la defensa anti-CSRF de la fase 4 funcionó como se diseñó;
  - Docker Desktop se detuvo durante la noche y hubo que reiniciarlo.

### 9.14 Limitaciones y pendientes de la fase 8

- **Arqueo:**
  - un solo arqueo por sesión, sin denominaciones (billetes y monedas) ni conciliación entre sesiones (backlog);
  - una sesión que se cierra sin arqueo (logout, bloqueo, abandono) no se puede arquear después.
- **Comprobante:**
  - sin logotipo ni datos fiscales, porque no existe configuración empresarial (backlog);
  - solo caracteres de WinAnsi; los demás salen como `?`.
- **Exportación:**
  - máximo 93 días por solicitud;
  - el CSV abierto con doble clic en Excel pierde los ceros a la izquierda de las identificaciones (el XLSX no);
  - el archivo temporal usa el disco del contenedor de la API.
- **Historial:** solo muestra hechos registrados; los cambios de datos del cliente están en la auditoría, no en la
  línea de tiempo.
- **Auditoría:**
  - las fechas del filtro se convierten con la zona horaria del navegador, no con la del negocio;
  - el filtro por usuario solo existe en la API (`userId`), no en la pantalla.
- **Pendiente de la fase 7 no abordado:** el listado de cargas masivas anteriores pasa al backlog.
- **Pendientes de ejecución:** `audit/endpoint-audit.mjs` y `audit/e2e/e2e-walkthrough.mjs` se actualizaron en
  `9207cf0` para el nuevo cierre, pero se ejecutarán contra el stack completo en la fase 9, como estaba previsto.
- **Accesibilidad:** las pantallas nuevas siguen los patrones de la fase 7 (etiquetas, `role="status"`/`alert`,
  nombres accesibles), pero no se auditaron con Lighthouse.

### 9.15 Fase 9 — qué se hizo y cómo se verificó

El detalle (niveles, cómo ejecutar, diseño del E2E y resultados) está en [`TESTING.md`](TESTING.md). Las evidencias
están en `docs/evidence/phase9/`.

| Cambio | Commit | Verificación |
|---|---|---|
| Suite E2E con Playwright Test en `e2e/`: cadena de 7 proyectos (`auth → admin → manager → cashier → reports → account → responsive`) con un «mundo» compartido. Los usuarios que usa el cajero los crea el administrador desde la interfaz. Se comprueban errores de JavaScript y HTTP tras cada paso, y las descargas se validan por su contenido | `b4b17db` | 52/52 en 3 ejecuciones seguidas sobre el mismo stack y en la del runner, sin reintentos |
| Corrección: el botón de descarga conservaba `disabled` y perdía el foco, por lo que Escape no cerraba el diálogo (lo encontró el E2E) | `7490674` | Prueba de componente que falló antes de la corrección; frontend 114/114 |
| Retirados el recorrido funcional `audit/e2e` (`MODE=full`) y los flujos Puppeteer de las fases 7–8, cubiertos por la suite nueva. `MODE=screens` se conserva y su política de consola ya no marca el 401 esperado de `/api/auth/refresh` (latente desde D-2) | `b5e01b2` | Capturas: 8/8 pasos, 0 errores de consola inesperados, 0 respuestas 5xx; `MODE=full` termina con código 2 y remite a `e2e/` |
| Batería de endpoints al día con el API v2: 9 endpoints nuevos en la matriz de roles y sección 12b con datos reales. Las expectativas cambiadas corresponden a contratos intencionados (ProblemDetails, cargas asíncronas sin contraseñas, idempotencia y conteo de filas en segundo plano); cada una está justificada en `TESTING.md` | `a2f952c` | 1104/1104 verificaciones, 100/100 endpoints de Swagger, 0 respuestas 5xx |
| Descripción de Swagger restaurada en la búsqueda de cliente por identificación | `c6db6da` | Hallado al revisar los endpoints nuevos |
| Prueba de concurrencia real al día: el cierre de caja exige el arqueo y se espera el correo encolado | `e46c593` | 14/14 |
| Runner único por niveles (`backend`, `frontend`, `stack`) con registro por paso y `summary.json` | `22ebdc1` | `backend frontend stack`: 15/15 pasos, 9 min 16 s, desde un stack creado desde cero y destruido al terminar |

**Errores encontrados al ejecutar las pruebas.**

- Defectos reales corregidos: la pérdida de foco tras las descargas (`7490674`), el 401 que contaba como error en el
  modo de capturas y la descripción de Swagger perdida.
- Fallos de las propias pruebas: varias suposiciones del E2E se ajustaron tras comprobar el comportamiento real:
  - el menú se agrupa por módulo;
  - formato `fila;error` del CSV de errores;
  - nombre accesible del botón del comprobante;
  - dos regiones `role="status"`.
- Límites de peticiones: la segunda ejecución del E2E recibía 429 en el inicio de sesión y la recuperación, que es lo
  correcto en producción. `e2e/compose.e2e.yml` sube solo esos límites (y el de cargas masivas para la batería) en el
  stack de pruebas. Los limitadores siguen cubiertos por `RateLimitingTests`.

### 9.16 Limitaciones y pendientes de la fase 9

- **Navegador y dispositivos:** el E2E solo corre en Chrome de escritorio con viewports emulados; no se probó en
  Firefox, Safari ni en dispositivos reales.
- **Lighthouse:** sigue sin medir las pantallas de la fase 8.
- **Capturas:** el modo de capturas no se portó a Playwright Test y queda fuera del runner.
- **CSV con solo la cabecera:** se acepta con 202 y el trabajo termina `Failed` con un motivo claro (ADR 0006). Se
  podría rechazar en la recepción leyendo una fila (backlog).
- **Límites de peticiones en el stack de pruebas:** el E2E y la batería no ejercitan los límites de producción; solo
  lo hacen las pruebas de integración.
- **CI:** el runner aún no se ejecuta en CI; se integra en la fase 10 (hecho: job `stack` de `ci.yml`).

### 9.17 Fase 10 — qué se hizo y cómo se verificó

Decisiones y alternativas descartadas: [ADR 0010](adr/0010-deployment-least-privilege-and-recovery.md). Las
evidencias están en `docs/evidence/phase10/`.

| Cambio | Commit | Verificación |
|---|---|---|
| Imágenes con versión exacta (`sdk:10.0.405`, `aspnet:10.0.16`, `nginx-unprivileged:1.31.7-alpine3.24`, `node:22.23.5-alpine3.24`, `mssql 2022-CU28-GDR1`, `mailpit v1.34.1`). `HEALTHCHECK` en las imágenes de la API y de nginx. API y web con `read_only`, `cap_drop: ALL`, `no-new-privileges` y `tmpfs`; nginx en el puerto 8080 sin root (S9) | `94e157b` | Los 4 contenedores en `healthy`; uid 1654 (API), 101 (nginx) y 10001 (SQL); escribir fuera de `/tmp` falla; nivel `stack` del runner en verde |
| `ForwardedHeaders:ForwardLimit` configurable (1–5). Con proxy TLS + nginx, todos los clientes compartían la IP del proxy y el límite de inicios de sesión | `c7eda5b` | `RateLimitingTests.Behind_a_tls_proxy_and_nginx_…`, que falló antes del cambio |
| Perfil `compose.prod.yml`: secretos obligatorios, sin puertos internos publicados, sin Mailpit, reinicio y rotación de logs. Después, separación del login migrador (`db_owner`, tarea `migrate` con `--migrate`) y el de la API (sin DDL: no puede desactivar el trigger de auditoría, pendiente de la fase 4) | `472fb98`, `5561019`, `8510179` | `prod-profile-test.txt`: compose se niega a arrancar sin secretos; `dbinit` y `migrate` terminan con 0; API `healthy` en Production; solo `127.0.0.1` publicado; Newman 190/277 a través de nginx con el login restringido; DDL y modificación de la auditoría rechazados (Msg 1088, 51000, 262). `SmokeTests` del arranque sin migraciones |
| Respaldo (`full`, `diff`, `log`) con `CHECKSUM`, `VERIFYONLY` y SHA-256, y restauración ordenada con `CHECKDB` | `f120b01` | `backup-restore-test.txt`: restauración al punto del respaldo del registro (A existe, B no) en 11 s; archivo alterado rechazado; respaldo del registro rechazado en `SIMPLE` |
| `dotnet format` sin cambios pendientes (requisito para bloquearlo en CI) | `5d8c106` | Build sin advertencias, unitarias en verde |
| `npm audit fix` dentro de los rangos permitidos | `c9b8725` | Dependencias de producción: 0 avisos. Quedan 18 en herramientas de desarrollo (riesgo aceptado en `SECURITY.md`) |
| GitHub Actions: `ci.yml` (backend, frontend, stack), `codeql.yml`, `dependency-review.yml` y Dependabot, con acciones fijadas por SHA | `80eb55d` | `actionlint` 1.7.12 sin avisos; cada paso ejecutado en local. **No ejecutado en GitHub** |
| Limpieza horaria de tokens caducados (pendiente de la fase 4) y retención de las cargas terminadas (pendiente de la fase 5, `Imports:RetentionDays`) | `c233300`, `3ecf473` | `ExpiredTokenCleanupTests` (2) |
| Cabeceras de seguridad de nginx también en los archivos estáticos (un `add_header` en un `location` anula los del servidor) | `bbb1037` | `curl -I` antes y después |
| `demo/seed-demo.mjs` adaptado al listado paginado de usuarios | `8e5e6d9` | `demo-seed.txt`: carga completa y segunda ejecución sin cambios |
| Documentación de la sección 15: `README.md` (reescrito para v2), `CLAUDE.md`, `CHANGELOG.md`, `ARCHITECTURE.md` (actualizado), `DATABASE.md`, `SECURITY.md`, `DEPLOYMENT.md`, `PERFORMANCE.md`, sección de CI en `TESTING.md`, retención en `BULK_IMPORTS.md`; diagramas Mermaid de sistema, capas, entidades, secuencias y despliegue | `16ea43b`, `7cd9717`, `bf89f70`, `0d48999` | Cada referencia a clases, pruebas y comandos se contrastó con el código; se corrigieron las que no existían |

**Errores encontrados al ejecutar.**

- La etiqueta local de `mssql:2022-latest` no coincidía con ninguna versión publicada: se fijó CU28-GDR1 y se validó
  con la regresión.
- `backup.sh` pasaba a `docker cp` una ruta del equipo mal convertida en Git Bash: se resolvió con `cygpath`.
- Dos servicios construyendo la misma etiqueta de imagen fallaban: `migrate` usa la imagen de la API con
  `pull_policy: never`.
- `sp_executesql` no admite `QUOTENAME()` como argumento: se usa una variable intermedia.
- La primera versión del perfil daba `db_owner` a la API, en contra de la nota de la fase 4 sobre el trigger. Se
  sustituyó por la separación de logins.
- Al documentar `SECURITY.md` aparecieron referencias a pruebas inexistentes y una afirmación incorrecta sobre la
  rotación de `JWT_KEY` (no cierra las sesiones: el token de refresco no depende de la clave). Se corrigieron, también
  en `.env.prod.example`.

### 9.18 Limitaciones y pendientes de la fase 10

- **CI sin ejecutar en GitHub:** el criterio de la fase pedía validar el workflow «con `act` o en una ejecución
  autorizada». `act` no está instalado y emularía mal Testcontainers; publicar exige autorización. La primera
  ejecución en GitHub es la verificación pendiente.
- **Proxy TLS:** documentado (Caddy) pero no probado con un certificado público; `ForwardLimit=2` sí está probado.
- **Una sola instancia**, actualización con un corte de segundos y SQL Server en el mismo servidor (ver
  `DEPLOYMENT.md`, «Limitaciones»).
- **Sin registro de imágenes ni firma**: las imágenes se construyen en el servidor desde una etiqueta de git.
- **Restauración sin `STOPAT`:** la granularidad es la del respaldo del registro (15 min).
- **Seguridad:** sin CSP; 18 avisos de `npm audit` en herramientas de desarrollo; `msdb` accesible como `guest`
  (riesgos aceptados en `SECURITY.md`).
- **`auditlog` sin retención**: decisión de negocio y legal, no técnica.
- **Fase 11:** `TECHNICAL_DEFENSE.md`, `REFACTOR_REPORT.md` y la revisión cruzada de criterios con rangos de línea
  verificados.

### 9.19 Fase 11 — qué se hizo y cómo se verificó

- **Revisión cruzada de criterios:** cada criterio de la sección 17 del encargo y cada hallazgo de §2 se contrastó con
  el código y con la evidencia. El resultado está en `docs/REFACTOR_REPORT.md`. Al revisarlo se corrigieron
  afirmaciones que no coincidían con el código; por ejemplo, ante un interbloqueo no hay reintento automático (503,
  ADR 0007) y el bloqueo de cuenta no es temporal.
- **Regresión de E1–E6:** 21 archivos de backend declaraban de nuevo varios tipos (reintroducidos entre las fases 4 y
  10). Se dividieron (`ef65996`) y `SourceLayoutTests` (`4b7c75e`) impide que vuelva a ocurrir: falla si un archivo de
  `src/` declara más de un tipo o un tipo con otro nombre. Control negativo: un archivo temporal con dos `record` hizo
  fallar la prueba, que nombró ambos tipos.
- **`docs/TECHNICAL_DEFENSE.md`** (`193987a`): recorrido de Angular a SQL Server, funcionalidades, cargas masivas,
  POO/SOLID, concurrencia, seguridad, decisiones, limitaciones y 30 preguntas razonadas. Sus 92 enlaces a código los
  comprueba `scripts/verify-doc-refs.mjs` (`6a3f521`): archivo, rango, identificador en la línea inicial y bloque de
  llaves completo. Se ejecutó al final, después de mover el código. Control negativo: 3 rangos alterados dieron 3
  fallos (`docs/evidence/phase11/verify-doc-refs.txt`).
- **Documentación corregida:** `SECURITY.md` (pruebas inexistentes citadas), `DATABASE.md` (`searchtext`, código de
  conflicto), `.env.prod.example` (efecto de rotar `JWT_KEY`) y la tabla de concurrencia de la defensa técnica.
- **Comprobaciones sin hallazgos:** ningún valor mágico fuera de `BusinessLimits`, ningún literal de estado en el
  frontend fuera de `core/constants/`, sin `any` y sin plantillas o estilos en línea; `check:arch` sin incumplimientos.
- **Ejecución final:** `node scripts/test-all.mjs backend frontend stack`, 15/15 pasos
  (`docs/evidence/phase11/test-all-output.txt`).

### 9.20 Limitaciones de la fase 11 y del proyecto

- **CI sin ejecutar en GitHub:** sigue pendiente de autorización para publicar.
- **31 de 46 componentes sin spec propio:** los cubren el E2E y las pruebas de fachadas y de estado.
- **Sin prueba dedicada del 409 por `rowversion`.**
- **`verify-doc-refs.mjs`** comprueba que el rango sea coherente (identificador y bloque completo), no que la
  explicación del texto sea correcta. Esa revisión fue manual.
- El resto de limitaciones abiertas está en la sección 5 de `docs/REFACTOR_REPORT.md`.

### 9.21 Fase 12 — auditoría de preparación para producción

Hallazgos clasificados por severidad y lo comprobado sin hallazgos en `docs/REFACTOR_REPORT.md` §4.2; evidencia en
`docs/evidence/phase12/`.

- **Alta:** tokens de recuperación e invitación en la query, visibles en los logs de acceso. Pasan al fragmento
  (`7161c54`). Control negativo: sin la línea que limpia la URL, 2 de las 3 pruebas del componente fallaron.
- **Media:** sin CSP (`eb933c7`, con su coste en FCP medido con Lighthouse) y respaldo silencioso de la zona horaria
  (`aaffc0a`).
- **Baja:** `OperationsAsync` dividido por bloques (`f0a0cef`).
- **Antes del paquete definitivo:** log de nginx sin la query de `/auth/` para los enlaces antiguos (`a87347d`, media),
  `RowVersionConflictTests` con control negativo (`c68ab96`), rutas relativas en el runner y la evidencia
  (`284fadd`) y la decisión sobre el certificado de SQL Server documentada (`a4c069b`).
- **Ejecución final:** `node scripts/test-all.mjs backend frontend stack`, 15/15 pasos en 6 min 49 s: 172 unitarias,
  112 de integración, 122 de frontend, E2E 53/53, Newman 0 fallos, batería 1104/1104 y concurrencia 14/14
  (`docs/evidence/phase12/test-all-output.txt`).
