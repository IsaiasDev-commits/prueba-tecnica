# InternetCash 2.0 — Informe final de la refactorización

Este informe cierra la refactorización de InternetCash (de la versión evaluada, etiqueta `v1.0-evaluacion`, a la rama
`feat/internetcash-v2-mvp`). Para cada criterio de aceptación del encargo indica la evidencia que lo sustenta o la
limitación que queda abierta, y resume el estado de cada hallazgo de la auditoría inicial.

Documentos relacionados:

| Documento | Para qué |
|---|---|
| [`REFACTOR_PLAN.md`](REFACTOR_PLAN.md) | Auditoría inicial (§2), plan por fases y registro detallado de cada fase (§9) |
| [`TECHNICAL_DEFENSE.md`](TECHNICAL_DEFENSE.md) | Explicación de cada decisión, con rutas y rangos de línea verificados |
| [`ARCHITECTURE.md`](ARCHITECTURE.md), [`adr/`](adr/) | Arquitectura resultante y las 10 decisiones con sus alternativas |
| [`TESTING.md`](TESTING.md), [`PERFORMANCE.md`](PERFORMANCE.md), [`SECURITY.md`](SECURITY.md) | Pruebas, mediciones y riesgos aceptados |
| [`evidence/`](evidence/) | Salidas reales de cada verificación, por fase |

---

## 1. Resumen

- **12 fases** completadas, con **143 commits** incrementales (Conventional Commits) sobre la etiqueta
  `v1.0-evaluacion`. El repositorio tiene 145 en total: esos 143 más los 2 de la versión 1 en `main`. No se ha reescrito el historial y no se ha hecho push.
- Se corrigieron todas las observaciones de la evaluación (E1–E10, F1–F9). La auditoría final encontró una regresión
  de E1–E6 (21 archivos con varios tipos, reintroducidos entre las fases 4 y 10). Se corrigió y ahora la vigila una
  prueba (§4).
- **Ejecución final** (`node scripts/test-all.mjs backend frontend stack`, stack Docker limpio): **15/15 pasos en 6 min 49 s, sin fallos, tras la auditoría de preparación para producción (`evidence/phase12/test-all-output.txt`)**.
- Queda una verificación sin hacer porque requiere autorización: el CI en GitHub. Los workflows están escritos y
  validados con `actionlint`, pero nunca se han ejecutado en GitHub porque eso exige publicar el repositorio (§5).

### 1.1 Antes y después

| Métrica | v1 (`v1.0-evaluacion`) | v2 | Evidencia |
|---|---|---|---|
| Pruebas de backend | 76 (EF InMemory) | 172 unitarias + 112 de integración con SQL Server real | `evidence/baseline/`, `evidence/phase12/test-all-*` |
| Pruebas de frontend | 14 (3 archivos) | 122 | ídem |
| E2E de los tres perfiles | Script manual | Playwright: 53/53 | ídem |
| Batería de endpoints | Script manual, 85 endpoints | 1104/1104 verificaciones sobre 100/100 endpoints, 0 respuestas 5xx | ídem |
| Archivo de backend con más tipos | `Entities.cs`: 21 entidades | 1 tipo por archivo (`SourceLayoutTests`) | §4 |
| Componente más grande | `admin.module.ts`: 663 líneas, 4 componentes | 166 líneas (`bulk-upload.component.ts`) | `npm run check:arch` |
| Plantillas separadas | 0 de 12 | Todas: 0 plantillas y 0 estilos en línea | `check:arch` |
| Literales de estado en el frontend | 43 | 0 fuera de `core/constants/` | auditoría §4 |
| Carga masiva de 5 000 usuarios | 523 s, síncrona | 2,1 s, en segundo plano | `evidence/phase5/bench`, `BULK_IMPORTS.md` |
| Filas por carga | Truncaba a 5 000 sin avisar | 100 000 filas sin truncar | `evidence/phase5/` |
| Listados (usuarios, turnos, pagos…) | 0,6–1,4 s y 31–80 MB, sin paginar | 9–17 ms y < 10 KB, paginados | `evidence/phase6/k6`, `PERFORMANCE.md` |
| Vulnerabilidades NuGet | 1 alta | 0 | `SECURITY.md` |
| Pagos duplicados por doble clic | Posibles | Bloqueados con `Idempotency-Key` | `PaymentIdempotencyTests`, concurrencia |
| Auditoría de acciones | No existía | Misma transacción, tabla de solo inserción | ADR 0004 |
| CI | No existía | `ci.yml` con backend, frontend y stack (sin ejecutar en GitHub) | `.github/workflows/` |

---

## 2. Criterios de aceptación del encargo (sección 17)

| # | Criterio | Estado | Evidencia o limitación |
|---|---|---|---|
| 1 | Se corrigieron las observaciones de la evaluación | ✅ | §3.1 y §3.2. Lo vigilan `SourceLayoutTests`, `ArchitectureTests` y `npm run check:arch` |
| 2 | Backend y frontend compilan | ✅ | `dotnet build -warnaserror`: 0 advertencias. `ng build` OK. `dotnet format --verify-no-changes` OK. Pasos 1–8 de `evidence/phase12/test-all-output.txt` |
| 3 | Las funcionalidades originales siguen operativas | ✅ | El inventario de `REFACTOR_PLAN.md` §1.3 se cubre con E2E de los tres perfiles y con Newman (190 peticiones y 277 aserciones sin fallos). El contrato OpenAPI de v1 no perdió ni cambió ninguna operación (`evidence/phase5/openapi-check.txt`, `evidence/phase6/openapi-check.txt`) |
| 4 | Pasan las pruebas existentes y las nuevas | ✅ | Ejecución final, §1. Ninguna de las 76 pruebas originales se eliminó ni se debilitó; los cambios de expectativa están justificados en `TESTING.md` |
| 5 | Las cargas masivas son verificables | ✅ | `BULK_IMPORTS.md`: diseño, mediciones de 1 000 a 100 000 filas e idempotencia. Pruebas `ClientImportTests` y `UserImportTests` (SQL Server real) y E2E de carga |
| 6 | Las reglas de concurrencia están comprobadas | ✅ | `ConcurrencyTests` y `CashCountTests` (SQL Server real), concurrencia del stack (14/14), k6 con 0 interbloqueos en ~5 250 ciclos (`evidence/phase6/k6`) y `RowVersionConflictTests` para la concurrencia optimista (fase 12) |
| 7 | Vulnerabilidades corregidas o documentadas | ✅ | S1–S11 resueltos (§3.6). Riesgos aceptados en `SECURITY.md`: sin CSP, 18 avisos de `npm audit` en herramientas de desarrollo, `msdb` accesible como `guest` |
| 8 | Docker Compose levanta el sistema | ✅ | El runner levanta el stack desde cero en cada ejecución. El perfil de producción se probó con logins separados (`evidence/phase10/prod-profile-test.txt`), y el respaldo y la restauración también (`backup-restore-test.txt`) |
| 9 | Tres perfiles verificados E2E | ✅ | Playwright `e2e/tests/` (administrador, gestor y cajero): 53/53 en Chrome |
| 10 | Documentación actualizada | ✅ | `README.md`, `docs/*.md`, 10 ADR y `CHANGELOG.md`. Los rangos de línea se verifican con `scripts/verify-doc-refs.mjs` (`evidence/phase11/verify-doc-refs.txt`) |
| 11 | Evidencia real de rendimiento | ✅ | `PERFORMANCE.md` con mediciones antes y después (k6 y benchmarks de cargas). **Limitación:** una repetición por escenario, en un solo equipo y sin nginx |
| 12 | Historial Git incremental | ✅ | 143 commits pequeños desde `v1.0-evaluacion` (145 con los 2 de la versión 1). Cada fase está registrada en `REFACTOR_PLAN.md` §9 con sus commits |
| 13 | Código defendible | ✅ | `TECHNICAL_DEFENSE.md`: recorrido de Angular a SQL Server, POO/SOLID con ejemplos reales, 30 preguntas razonadas y 92 referencias de código verificadas |

---

## 3. Estado de los hallazgos de la auditoría inicial

La descripción completa de cada hallazgo está en `REFACTOR_PLAN.md` §2, y su resolución detallada en §9.

### 3.1 Observaciones de la evaluación: backend

| # | Hallazgo | Estado | Cómo se resolvió |
|---|---|---|---|
| E1 | 21 entidades en un archivo | ✅ | Un archivo por entidad en `Domain/Entities/` |
| E2 | 51 DTO en un archivo | ✅ | `Application/Dtos/<Módulo>/`, un DTO por archivo |
| E3 | 15 controladores en 4 archivos | ✅ | Un controlador por archivo |
| E4 | 21 configuraciones EF en un archivo | ✅ | Un archivo por configuración en `Persistence/Configurations/` |
| E5 | 8 tipos en `InfrastructureServices.cs` | ✅ | Archivo eliminado; cada servicio en el suyo |
| E6 | Clases auxiliares escondidas | ✅ | `CashOperationGuard`, `SessionTerminator`, `CurrentUser` y los demás, cada uno en su archivo |
| E7 | Duplicación (`SaveUniqueAsync`, `SaveConcurrentAsync`, `Get(row…)`) | ✅ | `SaveChangesExtensions` y `SpreadsheetRowExtensions` en `Application/Common/`, compartidas por todos los servicios |
| E8 | Unicidad detectada por el texto del mensaje | ✅ | Números 2601/2627 en `SqlServerErrors` → `UniqueConstraintViolationException` (ADR 0001). Probado con SQL Server real |
| E9 | Valores mágicos | ✅ | `BusinessLimits`, opciones tipadas (`ImportOptions`, `RateLimitOptions`…) y la tabla `Mappings` de errores |
| E10 | Roles concatenados a mano | ✅ | Constantes de combinaciones en `Roles` |

### 3.2 Observaciones de la evaluación: frontend

| # | Hallazgo | Estado | Cómo se resolvió |
|---|---|---|---|
| F1 | Componentes de 400–663 líneas | ✅ | 49 componentes standalone; el mayor tiene 166 líneas. `check:arch` falla por encima de 250 |
| F2 | Ninguna plantilla separada | ✅ | TS, HTML, SCSS y spec en archivos separados; `check:arch` lo vigila |
| F3 | Cargas sin manejo de error (esqueleto infinito) | ✅ | `Loadable` y `serverPage()` con estados de carga, error y reintento. `check:arch` rechaza un `subscribe` sin manejo de error |
| F4 | Suscripciones sin ciclo de vida | ✅ | `takeUntilDestroyed`, `submission()`. Los `subscribe` directos bajaron de 52 a 14, todos con error o ligados al ciclo de vida |
| F5 | 43 literales de estado | ✅ | Constantes y etiquetas en `core/constants/`; 0 literales fuera de ellas |
| F6 | El dashboard descargaba todos los turnos y pagos | ✅ | Agregados calculados en el servidor (fase 6) |
| F7 | Mezcla de HTTP, negocio y presentación | ✅ | Fachadas provistas en el componente (`CashDeskFacade`…), un cliente HTTP por recurso (ADR 0008) |
| F8 | 3 archivos de prueba | ⚠️ Parcial | De 14 a 122 pruebas, más E2E. **31 de 49 componentes no tienen spec propio**: los presentacionales y los que delegan en fachadas probadas. Los cubre el E2E (§5) |
| F9 | `api.services.ts` con 14 clientes | ✅ | `core/api/`, un archivo por recurso |

### 3.3 Arquitectura y POO

| # | Estado | Resolución |
|---|---|---|
| A1 Application depende de EF Core | ⚠️ Aceptado con mitigación | ADR 0001: Application usa `DbSet` como repositorio, pero las transacciones y los errores del proveedor pasan por puertos propios. `ArchitectureTests` impide depender de SqlClient, SqlServer o Relational |
| A2 Modelo anémico | ✅ con desviación | Las máquinas de estados están en las entidades (`Turn.Call`, `Payment.Void`…). Los setters siguen públicos por EF; la encapsulación la garantiza una prueba sobre el IL de Application (ADR 0002) |
| A3 Sin objetos de valor | ✅ con desviación | `Money`, `EmailAddress`, `Identification`… validan y normalizan en la entrada. Las columnas siguen siendo primitivas para conservar las búsquedas `LIKE` (ADR 0002) |
| A4 Servicios grandes | ✅ | Las cargas masivas salieron a `Imports/`. El servicio más largo de Application es `AuthAppService`, con 316 líneas (login, refresco, recuperación) |
| A5 Sin pruebas de arquitectura | ✅ | `ArchitectureTests`, `DomainEncapsulationTests` (IL), `SourceLayoutTests`, `AuthorizationMatrixTests` y `check:arch` |
| A6 Ids de rol acoplados a la semilla | ✅ documentado | `DATABASE.md`: roles y estados son catálogos de solo lectura cargados por las migraciones, y la lógica depende de sus códigos |

### 3.4 Cargas masivas, rendimiento y concurrencia

| # | Estado | Resolución |
|---|---|---|
| B1 Truncamiento silencioso | ✅ | Sin límite de filas oculto; 100 000 filas probadas |
| B2 Procesamiento en la petición | ✅ | Cola en SQL Server y worker en segundo plano; la recepción responde 202 (ADR 0006) |
| B3 N+1 | ✅ | Una consulta por lote de 500 filas contra la base de datos |
| B4 Todo en memoria | ✅ | Lectura por lotes: 100 000 filas XLSX con +8 MB de memoria (`BULK_IMPORTS.md`) |
| B5 Un conflicto descartaba todo | ✅ | Transacción por lote, errores por fila y reanudación desde el último lote confirmado |
| B6 Sin estado ni idempotencia | ✅ | `importjob` con progreso, errores descargables, hash del archivo y retención de 90 días |
| B7 Validación solo por extensión | ✅ | Firma del archivo y límites de descompresión |
| B8 Contraseñas en el archivo | ✅ | La carga de usuarios ya no lleva contraseñas: envía invitaciones |
| P1 Sin paginación | ✅ | `PagedResult`, máximo 100 por página |
| P2 `LIKE '%x%'` | ✅ | Columna calculada `searchtext` con collation binaria (medido en `PERFORMANCE.md`) |
| P3, P4 Subconsultas en `CashDto`, una consulta por petición | ✅ medido, sin cambios | 1,4–1,6 ms medidos: optimizarlo no compensa (`PERFORMANCE.md`) |
| P5 Sin mediciones | ✅ | k6 y benchmarks antes y después |
| C1 Pagos sin idempotencia | ✅ | `Idempotency-Key` (el frontend siempre la envía; en la API es opcional, §5) |
| C2 Anulación sin motivo | ✅ | `Payment.Void` registra motivo, usuario y fecha |
| C3 Concurrencia sin pruebas reales | ✅ | Testcontainers con SQL Server en CI y en el runner |
| C4 Sin política ante interbloqueo | ✅ con decisión | ADR 0007: **sin reintento automático**. SQL Server ya revirtió la transacción, la API responde 503 con un código estable y el cliente reintenta. `DeadlockTests` provoca un interbloqueo real, y k6 no registró ninguno en ~5 250 ciclos |
| C5 Aislamiento sin documentar | ✅ | `READ_COMMITTED_SNAPSHOT` activado y documentado en `DATABASE.md` |

### 3.5 Errores, observabilidad, pruebas y despliegue

| # | Estado | Resolución |
|---|---|---|
| O1 Formato de error propio | ✅ | Problem Details con `code` estable (ADR 0005) |
| O2 `/health` superficial | ✅ | `/health/ready` comprueba SQL Server |
| O3 Sin logs estructurados | ✅ | Logs JSON con el id de correlación en el ámbito, fuera de Development. Sin métricas ni trazas distribuidas (fuera del alcance de un MVP de una instancia) |
| T1 Scripts sueltos | ✅ | `scripts/test-all.mjs` |
| T2 Sin CI | ⚠️ | `ci.yml` escrito y validado con `actionlint`, sin ejecutar en GitHub (§5) |
| T3 Migraciones al arrancar | ✅ | En producción, tarea `migrate` separada y API sin permisos de DDL (ADR 0010) |
| T4 Sin respaldo | ✅ | Respaldo completo y de registro, restauración probada (`evidence/phase10/backup-restore-test.txt`) |

### 3.6 Seguridad

| # | Estado | Resolución |
|---|---|---|
| S1 JWT en `localStorage` | ✅ | Token de acceso de 15 min en memoria y refresco en cookie `HttpOnly` `Secure` rotada (ADR 0003) |
| S2 Sin límite de peticiones | ✅ | `RateLimitPolicies` por IP en login, recuperación y cargas. El bloqueo de cuenta al tercer intento se mantiene (lo levanta el administrador o la recuperación de contraseña); el límite por IP impide bloquear cuentas ajenas en masa |
| S3 Paquete vulnerable | ✅ | Actualizado; 0 vulnerables |
| S4 Swagger expuesto | ✅ | Solo en Development |
| S5 Enumeración por tiempo | ✅ | Respuesta constante con cola en segundo plano (`PasswordRecoveryTimingTests`) |
| S6 Sin auditoría | ✅ | `auditlog` de solo inserción (trigger) en la misma transacción |
| S7 IP del proxy | ✅ | `ForwardedHeaders` con red de confianza |
| S8 Sin correlación | ✅ | `CorrelationId` toma `X-Correlation-Id` o el `X-Request-Id` del frontend y lo lleva a los logs, la respuesta y la auditoría |
| S9 nginx como root, imágenes sin versión fija | ✅ | Usuario sin privilegios y versiones fijas |
| S10 Credenciales de desarrollo | ✅ mitigado | La API se niega a arrancar con ellas fuera de Development |
| S11 Correo en los logs | ✅ | Sin el destinatario en los logs |

---

## 4. Hallazgos de la auditoría final (fase 11)

| Hallazgo | Acción | Verificación |
|---|---|---|
| **21 archivos de backend con más de un tipo**, reintroducidos entre las fases 4 y 10 (por ejemplo `RateLimiting.cs`, `ImportDtos.cs`, `ExpiredTokenCleanup.cs`). Contradecía E1–E6 | Divididos en un archivo por tipo (`ef65996`) | Build sin advertencias, formato OK, pruebas en verde |
| La regla «un tipo por archivo» no tenía ninguna prueba que la impidiera volver | `SourceLayoutTests` (`4b7c75e`): falla si un archivo de `src/` declara más de un tipo o un tipo con otro nombre | Control negativo: un archivo temporal con dos `record` hizo fallar la prueba, que nombró ambos tipos |
| Los rangos de línea de la documentación podían quedar desfasados | `scripts/verify-doc-refs.mjs` (`6a3f521`): comprueba el archivo, el rango, el identificador citado y que el bloque esté completo | 92 referencias OK. Control negativo: 3 rangos alterados a propósito dieron 3 fallos |
| `SECURITY.md` citaba pruebas inexistentes y `DATABASE.md` describía mal `searchtext` | Corregidos con los nombres reales | Revisión cruzada con el código |
| Tabla de concurrencia de la defensa técnica con pruebas mal atribuidas | Reescrita con las pruebas reales, indicando que el 409 por `rowversion` no tenía una prueba dedicada (añadida en la fase 12, §4.2) | `TECHNICAL_DEFENSE.md` §6 |

Comprobaciones sin hallazgos: no quedan literales de estado en el frontend, ni `any`, ni plantillas o estilos en
línea, ni NgModules. `check:arch` pasa sin incumplimientos. (Esta sección afirmaba también que no quedaban valores
mágicos; la auditoría previa a la entrega encontró uno, ver §4.1.)

### 4.1 Auditoría previa a la entrega

Revisión de sobreingeniería, código sin uso, duplicación, comentarios y consistencia, sin cambiar funcionalidades ni
eliminar pruebas.

| Hallazgo | Acción | Commit |
|---|---|---|
| `TurnRules` solo delegaba en `TurnCode`; dos de sus métodos solo los usaban las pruebas y su constante nadie | Eliminado. Los servicios usan `TurnCode` y las pruebas apuntan a `TurnCode` con los mismos datos y aserciones | `44c5ac2` |
| `RuleErrorsExtensions.Also`, un encadenamiento con dos usos | Sustituido por tres sentencias directas | `44c5ac2` |
| `CorrelationId.MaxLength` sin uso | Eliminada | `44c5ac2` |
| Unos 50 comentarios citaban códigos del plan («D-3», «hallazgo S5», «fase 8») o lo que el código hacía antes | Reescritos para explicar el porqué; donde importa, remiten al ADR | `76902a4` |
| El límite de 2 cajeros por caja escrito 7 veces en el frontend (valor mágico) | Constante `MAX_CASHIERS_PER_CASH` | `1f6c877` |
| Estado de caja e indicador de cupos copiados en las pantallas de administrador y gestor; tabla de cobros por forma de pago copiada en el cierre de caja y en el reporte de sesiones | Tres componentes compartidos con el mismo marcado y 5 pruebas nuevas | `1f6c877` |
| `localDay` solo lo usaba su prueba; cinco banners de comentario de cuando varios componentes compartían archivo (uno describía el componente equivocado) | Eliminados; la prueba comprueba la misma conversión con `isoDate` | `95ac919` |
| `Frontend/.vscode/` (plantilla de `ng new`, con `mcp.json` de un asistente) versionado | Fuera del repositorio y en `.gitignore` | `feb2567` |
| **Defecto del script de la batería de endpoints**, encontrado al repetir la regresión de noche: calculaba «hoy» en UTC, pero la API filtra por día de negocio (`App:TimeZone`, Ecuador, UTC−5). Entre las 19:00 y las 24:00 de Ecuador pedía el día siguiente: «Incluye la sesión abierta de la caja A» fallaba y una verificación dependiente se omitía (1102/1103). Las ejecuciones anteriores, de día, no lo veían | `businessToday()` en la zona del negocio (`BUSINESS_TZ`, por defecto `America/Guayaquil`). La expectativa no cambia | Este commit; fallo en `evidence/phase11/endpoint-audit-business-date-failure.txt` |
| `ARCHITECTURE.md` repetía el recorrido del pago, la secuencia de la carga masiva y la tabla SOLID; `TESTING.md` arrastraba tablas históricas de la fase 9 | Una sola ubicación por explicación, con enlaces; `TESTING.md` de 298 a 165 líneas y `ARCHITECTURE.md` de 245 a 189 | `2f399eb` y este commit |

Revisado y mantenido a propósito:

- **Interfaces con una sola implementación** (`IClock`, `IPasswordHasher`, `ITokenService`…): todas son puertos hacia
  Infrastructure que la arquitectura en capas necesita, y permiten los dobles de prueba.
- **`ClientRules.ValidateIdentification` y `CommonRules.ValidateEmail`** también delegan en objetos de valor, pero
  forman, junto con el resto de `*Rules`, la API de validación uniforme que usa Application.
- **La recuperación de contraseña valida el correo con 120 caracteres** (`Clients.Email`) y los usuarios admiten 100.
  No es un fallo, porque un correo más largo no puede pertenecer a ningún usuario, y cambiarlo alteraría la respuesta
  (202 → 400).
- **Atributos repetidos en los dos endpoints de carga masiva**: son declarativos y deben verse en cada endpoint.
- **`audit/`** (scripts y evidencia de v1): los citan los informes de v1, que no se modifican.
- **`REFACTOR_PLAN.md` y `TECHNICAL_DEFENSE.md`** siguen siendo extensos: el primero es el registro de evidencia de
  cada fase y el segundo responde a lo que pedía el encargo (rutas, rangos verificados y preguntas razonadas).

Herramientas: analizadores de .NET (IDE0059/IDE0060/IDE0052, con control negativo; IDE0051 no detectó un método
privado de prueba en este entorno, así que los miembros sin referencias se buscaron con un script), búsqueda de
exportaciones sin uso en el frontend, detección de bloques duplicados de 6 líneas o más, `verify-doc-refs.mjs` y una
comprobación de enlaces relativos de toda la documentación (0 rotos).

### 4.2 Auditoría de preparación para producción (fase 12)

Revisión de buenas prácticas, seguridad, arquitectura, base de datos y frontend antes de un despliegue real. Los
hallazgos se clasifican por su impacto en producción. No hubo hallazgos críticos.

| Severidad | Hallazgo | Acción | Commit |
|---|---|---|---|
| **Alta** | Los enlaces de recuperación (30 min) y de invitación (72 h) llevaban el token en la query (`?token=`). Esa URL queda en el log de acceso de nginx y del proxy TLS y en el historial del navegador: quien leyera esos logs podía fijar la contraseña de la cuenta, también la de un administrador invitado | El token viaja en el fragmento (`#token=`), que el navegador no envía al servidor. La pantalla lo lee y lo retira de la barra y del historial. Los enlaces antiguos con `?token=` siguen funcionando | `7161c54` |
| **Media** | El documento se servía sin Content-Security-Policy: cualquier XSS ejecutaría código con la sesión del usuario, incluido el token de acceso en memoria | CSP con `script-src 'self'`, sin orígenes externos, `frame-ancestors 'none'`, y `Permissions-Policy`. Se desactivó `inlineCritical`, que generaba un `onload` en línea. Coste medido: FCP +1,8 s en red lenta y +262 ms en escritorio, LCP igual ([`PERFORMANCE.md`](PERFORMANCE.md#csp-y-css-crítico)) | `eb933c7` |
| **Media** | `BusinessClock` capturaba cualquier error al buscar `App:TimeZone` y usaba UTC−5 sin avisar. Una zona mal escrita desplazaría el día de negocio de arqueos, reportes y filtros sin dejar rastro | La API no arranca y el mensaje nombra la clave. La imagen trae tzdata y Windows resuelve los identificadores IANA, así que el respaldo solo ocultaba errores. 2 pruebas nuevas | `aaffc0a` |
| **Baja** | `DashboardAppService.OperationsAsync`, de 109 líneas, encadenaba cinco agregaciones independientes | Un método privado por bloque, con las mismas consultas y resultados | `f0a0cef` |
| **Baja** | 18 avisos de `npm audit` (5 altos) en las herramientas de build de Angular | Sin cambios: no llegan al bundle (0 avisos en producción) y corregirlos exige Angular 22. Riesgo aceptado en `SECURITY.md` | — |

Revisión previa al paquete definitivo:

| Severidad | Hallazgo | Acción | Commit |
|---|---|---|---|
| **Media** | Los enlaces con `?token=` enviados antes del cambio siguen siendo válidos hasta 72 h, y nginx registraba el token en la línea de la petición y otra vez en el `Referer` de cada petición de la página (reproducido: 3 apariciones) | Formato de log `auth_safe`: la query de las rutas `/auth/` y del `Referer` se sustituye por `[oculto]`. Tras la suite E2E, 0 tokens en los logs de nginx y de la API | `a87347d` |
| **Baja** | La concurrencia optimista (`rowversion`) no tenía una prueba que forzara el conflicto | `RowVersionConflictTests` sobre SQL Server real, para turnos y contratos. Control negativo: sin el guardado intermedio, el segundo guardado no falla | `c68ab96` |
| **Baja** | `test-all.mjs` imprimía la ruta absoluta de los registros, que acababa en la evidencia guardada junto con la ruta del equipo | El runner imprime rutas relativas; la evidencia anterior pierde ese prefijo (resultados intactos) | `284fadd` |
| **Baja** | La API no valida el certificado de SQL Server (`TrustServerCertificate=True`, con `Encrypt=True`) | Sin cambio de código: SQL Server no publica puertos y el tráfico no sale de la red Docker del servidor. Documentado como riesgo aceptado, con el cambio obligatorio si la base pasa a otra máquina | `a4c069b` |

Comprobado sin hallazgos (evidencia en [`evidence/phase12/`](evidence/phase12/)):

- **Secretos:** `gitleaks` sobre los 138 commits que tenían entonces todas las ramas (136 de la rama y 2 de la versión 1) encontró 4 coincidencias, todas falsos positivos o
  credenciales de desarrollo públicas que la API rechaza fuera de Development. Nunca se versionó un `.env` real, una
  clave ni un certificado. **No hay que rotar ningún secreto.** `appsettings.json` no tiene secretos, y `compose.prod.yml`
  los exige desde `.env.prod`, que está en `.gitignore`.
- **Dependencias:** NuGet sin paquetes vulnerables, también los transitivos. npm de producción con 0 avisos.
- **Inyección SQL:** solo `SqlQuery`/`ExecuteSqlInterpolated` parametrizados. Los procedimientos no usan SQL dinámico.
- **XSS:** ni `innerHTML`, ni `bypassSecurityTrust`, ni `eval`. Correos, PDF y CSV escapan los valores del usuario
  (el CSV también neutraliza fórmulas).
- **CSRF:** la cookie de refresco es `HttpOnly`, `SameSite=Strict`, limitada a `/api/auth` y con comprobación de
  `Origin`. El resto de la API usa Bearer.
- **IDOR:** las operaciones de caja exigen la caja abierta del cajero (`CashOperationGuard`). Clientes, contratos y
  pagos son de lectura compartida, igual que sus listados. El comprobante de un pago anulado es accesible al cajero
  a propósito (batería de endpoints).
- **Asignación masiva:** los controladores solo reciben DTO, nunca entidades.
- **Logs y respuestas:** sin direcciones de correo, sin contraseñas, tokens ni cuerpos de petición. Los 500 no incluyen
  mensaje ni traza.
- **Sesión y roles:** cada petición valida la sesión en la base. `AuthorizationMatrixTests` impide endpoints anónimos
  no previstos.
- **CORS, límites y cabeceras:** lista blanca de orígenes; límites en login, recuperación, refresco y cargas; `nosniff`,
  `DENY` y `Referrer-Policy` en todas las respuestas de nginx, también en las de la API.
- **Arquitectura:** referencias Api → Infrastructure → Application → Domain sin ciclos (`ArchitectureTests`).
- **Base de datos:** los bucles con `await` agrupan los cambios en un solo `SaveChanges` o son lotes acotados (cargas,
  invitaciones). Los listados que crecen paginan en el servidor. Los `catch` generales liberan recursos y relanzan, o
  son de servicios en segundo plano que registran el error y siguen.
- **Frontend:** `strict` y `strictTemplates`. Todas las suscripciones son peticiones HTTP que terminan solas o usan
  `takeUntilDestroyed`. En el navegador solo se guarda la preferencia del menú lateral.

Revisado y mantenido a propósito:

- **`LoginAsync` (82 líneas)** es una única transacción con bloqueo de fila. Dividirlo separaría el bloqueo del commit
  y del orden de las comprobaciones contra la enumeración de usuarios, que es lo que hay que leer junto.
- **`ClientHistoryAppService.HistoryAsync`** es largo porque cada rama de la `UNION ALL` debe proyectar todas las
  columnas para que EF Core la traduzca a una sola consulta.
- **`/swagger/` en nginx:** en producción responde 404, porque la API solo publica Swagger en Development, y en
  desarrollo es una URL documentada.

---

## 5. Limitaciones conocidas

Ninguna se presenta como resuelta. Cada una tiene su detalle en `REFACTOR_PLAN.md` §9 o en el documento indicado.

| Limitación | Impacto | Qué haría falta |
|---|---|---|
| **El CI nunca se ha ejecutado en GitHub** | El runner local hace lo mismo, pero los workflows en sí no se han probado | Autorización para publicar y una primera ejecución |
| Proxy TLS (Caddy) documentado pero sin probar con un certificado público | El despliegue real requiere HTTPS para la cookie `Secure` | Probarlo en un servidor con dominio |
| Una sola instancia: archivos de importación en un volumen local y colas de correo en memoria | Escalar horizontalmente requiere almacenamiento compartido | Fuera del alcance del MVP (`DEPLOYMENT.md`) |
| CSP con `style-src 'unsafe-inline'`; 18 avisos de `npm audit` en herramientas de desarrollo; `msdb` accesible como `guest` | Riesgos aceptados | `SECURITY.md` |
| 31 de 49 componentes sin spec propio | Cubiertos por E2E y por las pruebas de fachadas y estado, no de forma aislada | Añadir specs de componentes presentacionales |
| `Idempotency-Key` opcional en la API | Un cliente de la API que no la envíe puede duplicar un pago | Hacerla obligatoria es un cambio incompatible |
| Mediciones de rendimiento con una repetición, en un equipo y sin nginx | Son orientativas, no estadísticas | Repetirlas en el entorno real |
| E2E solo en Chrome de escritorio; Lighthouse sin cubrir las pantallas de la fase 8 | Otros navegadores sin probar | Ampliar la matriz de Playwright |
| Restauración sin `STOPAT`; `auditlog` sin retención | Granularidad de 15 min; crecimiento de la auditoría | Decisión de negocio y legal |
| Arqueo sin denominaciones, comprobante sin datos fiscales, exportación limitada a 93 días | Alcance del MVP | Backlog (`REFACTOR_PLAN.md` §9.14) |

---

## 6. Resumen por fase

| Fase | Resultado principal |
|---|---|
| 1. Auditoría y línea base | 76/76 y 14/14 pruebas; 1 vulnerabilidad alta; 10 decisiones que requerían aprobación (D-1…D-7 aprobadas) |
| 2. Correcciones de la evaluación | E1–E10 y F1–F5 resueltos; OpenAPI idéntico |
| 3. Arquitectura y POO | Puertos de persistencia, comportamiento en el dominio, objetos de valor, pruebas de arquitectura (76 → 118) |
| 4. Backend y seguridad | Problem Details, sesión con refresco, límites de peticiones, auditoría y primeras 39 pruebas con SQL Server real |
| 5. Cargas masivas | Cola en segundo plano, 100 000 filas, 5 000 usuarios de 523 s a 2,1 s |
| 6. Rendimiento y concurrencia | Paginación, idempotencia, reintento ante interbloqueo; listados de 0,6–1,4 s a 9–17 ms |
| 7. Frontend y UX | Standalone, fachadas, un único patrón de estado; accesibilidad 100 en Lighthouse |
| 8. Funcionalidades MVP | Arqueo y cierre, comprobante PDF, historial del cliente, reportes exportables y pantalla de auditoría |
| 9. Pruebas integrales | Runner único: E2E Playwright de los tres perfiles, Newman, batería de endpoints y concurrencia |
| 10. Docker, CI/CD y documentación | Imágenes endurecidas, perfil de producción con mínimo privilegio, respaldo y restauración, CI y documentación completa |
| 11. Auditoría final | Regresión de E1–E6 corregida con una prueba que la vigila, verificador de rangos de línea, defensa técnica e informe final |
