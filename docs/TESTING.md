# Pruebas de InternetCash 2.0

Qué se prueba, cómo ejecutar cada nivel, el último resultado real y los límites conocidos.

## Última ejecución completa

**Fecha:** 2026-12-26, 05:35 UTC (00:35 en Ecuador). **Comando:** `node scripts/test-all.mjs backend frontend stack`,
sobre un stack creado desde cero y destruido al terminar. Incluye el día de negocio del frontend
(`shared/utils/dates.ts`), la corrección de zona horaria del E2E y `LogSanitizer`.

- **Resultado:** 15/15 pasos en 9 min 25 s, sin reintentos.
  - **Backend:** 0 advertencias; 182/182 unitarias; 112/112 de integración con SQL Server real.
  - **Frontend:** tipos sin errores, 140/140 en Vitest, `check:arch` OK y build de producción.
  - **Stack:** E2E 53/53; Newman con 190 peticiones y 277 aserciones, 0 fallos; batería 1104/1104 sobre 100/100
    endpoints; concurrencia OK.
- **Evidencia:** [`frontend-business-date-test-all-output.txt`](evidence/phase12/frontend-business-date-test-all-output.txt).
  Ejecuciones anteriores del mismo día:
  - 05:15 UTC: [`e2e-timezone-test-all-output.txt`](evidence/phase12/e2e-timezone-test-all-output.txt);
  - 03:17 UTC: [`test-all-output.txt`](evidence/phase12/test-all-output.txt) y
    [`test-all-summary.json`](evidence/phase12/test-all-summary.json).
- **Navegador en otra fecha:** antes de esta ejecución, el E2E completo pasó 53/53 con el navegador en
  `Pacific/Honolulu` (todavía el 25 de diciembre) mientras en Ecuador ya era el 26
  ([evidencia](evidence/phase12/frontend-business-date.txt)).
- **Fallo de Playwright en GitHub Actions (ejecución 51899114556):** 42 pasadas, 1 fallida y 10 sin ejecutar, a las 23:55
  de Ecuador. El navegador del runner estaba en UTC y su «hoy» ya era el día siguiente. Se reprodujo en local y se corrigió
  ([evidencia](evidence/phase12/e2e-ci-timezone-failure.txt)).
- **Ejecución fallida de la fase 11:** a las 01:47 UTC la batería dio 1102/1103 porque su script calculaba «hoy» en UTC y la
  API filtra por día de negocio. Corregido en el script, sin cambiar la expectativa
  ([evidencia](evidence/phase11/endpoint-audit-business-date-failure.txt)).

Las ejecuciones anteriores, con las salidas de cada suite por separado, están en `docs/evidence/phase9/` a
`phase12/`.

## Niveles

| Nivel | Dónde | Qué cubre | Base de datos |
|-------|-------|-----------|---------------|
| Unitarias | `Backend/tests/InternetCash.Tests` (23 clases) | Invariantes del dominio y objetos de valor; servicios con dobles; lectores y escritores CSV/XLSX; comprobante PDF; reglas de arquitectura (capas, IL, un tipo por archivo); regresiones de auditoría | Ninguna o en memoria |
| Integración | `Backend/tests/InternetCash.IntegrationTests` (20 clases) | La API completa (`WebApplicationFactory`) con migraciones y procedimientos reales: Problem Details, matriz de autorización, sesión y recuperación en tiempo constante, límites de peticiones, importaciones, idempotencia, interbloqueos, concurrencia, arqueo, reportes, exportación y auditoría | SQL Server 2022 en Testcontainers, una base por clase |
| Frontend | `Frontend/src/**/*.spec.ts` (32 archivos) | Validadores, guards e interceptores (también fechas UTC con descargas binarias); día de negocio con el navegador en UTC, Argentina y Ecuador; componentes con `TestBed`; estados de carga y foco | — |
| E2E | `e2e/` (Playwright Test, 7 specs) | Recorridos reales en Chrome de los tres perfiles (detalle debajo) | Stack Docker completo |
| Contrato HTTP | `Postman/` (Newman) | 190 peticiones; también sirve de documentación ejecutable de la API | Stack Docker |
| Batería de endpoints | `audit/endpoint-audit.mjs` | Cada endpoint de Swagger sin token, con token manipulado, caducado o revocado y con los 3 roles; casos límite con persistencia comprobada por SQL; reinicio de la API; ausencia de 5xx | Stack Docker |
| Concurrencia real | `Backend/tests/concurrency/concurrency-check.mjs` | Apertura de caja y llamada de turno simultáneas, logout durante operaciones, sesión abandonada, consumo paralelo de un token de recuperación | Stack Docker |

### Lo que el E2E recorre por perfil

Los nombres de las pruebas describen cada comportamiento: `cd e2e && npx playwright test --list`.

| Spec | Pruebas | Contenido |
|------|---------|-----------|
| `01-auth` | 4 | Validación del login, mensaje genérico ante credenciales inválidas, ruta protegida sin sesión, Swagger a través de nginx |
| `02-admin` | 10 | Menú igual al de la API, dashboard y fechas, usuarios (alta, validación, edición, estado), carga masiva con CSV de errores, cajas, servicios y catálogos |
| `03-manager` | 7 | Permisos del gestor, usuarios pendientes de aprobación, cajas y asignaciones |
| `04-cashier` | 20 | Apertura de caja con fondo y exclusividad (409), clientes, contratos, pago con `Idempotency-Key`, comprobante PDF, cambios de servicio y forma de pago, turnos, arqueo con y sin diferencia, historial del cliente, carga masiva, XSS, rutas prohibidas y revocación al cerrar sesión |
| `05-reports` | 6 | Ingresos diarios, sesiones de caja, exportación CSV/XLSX (más de 93 días se bloquea sin llamar a la API), auditoría, exportación del gestor |
| `06-account` | 2 | Bloqueo por intentos fallidos; recuperación por correo (Mailpit) con token de un solo uso |
| `07-responsive` | 3 | Una sesión por rol en 5 resoluciones, sin desplazamiento horizontal |

## Cómo ejecutar

Requisitos:

- Docker, para Testcontainers y el stack.
- Node 22.
- Google Chrome. Playwright usa el canal `chrome`, sin descargar navegadores.
- Dependencias instaladas: `npm ci` en `Frontend/` y en `e2e/`.

No hace falta un SDK de .NET 10 local: sin él, el runner usa el contenedor del SDK, igual que `dn.sh`.

```bash
node scripts/test-all.mjs                      # backend + frontend (~6 min)
node scripts/test-all.mjs stack                # stack limpio + E2E, Newman, batería y concurrencia (~4 min)
node scripts/test-all.mjs backend frontend stack
node scripts/test-all.mjs stack --keep-stack   # conserva el stack para inspeccionarlo
```

Cada paso deja su registro en `test-results/<fecha>/`, junto con `summary.json`. El código de salida es 1 si algún paso falla. Si fallan el build o el arranque del stack, el resto de su nivel se marca como omitido.

### Ejecutar una suite por separado

```bash
# Backend (desde la raíz; dn.sh ejecuta el SDK en contenedor)
./dn.sh dotnet test tests/InternetCash.Tests
./dn.sh dotnet test tests/InternetCash.IntegrationTests --filter 'FullyQualifiedName~CashCountTests'

# Frontend: en Windows, desde una ruta con la unidad en mayúscula (C:\...), o con el runner
cd Frontend && npx ng test --watch=false

# Stack de pruebas: proyecto Docker propio (icash-e2e), puertos 4700/5500/8030/1438
docker compose -p icash-e2e --env-file audit/final.env -f docker-compose.yml -f e2e/compose.e2e.yml up -d --build
cd e2e && npx playwright test                     # informe HTML en e2e/reports/html
npx newman run Postman/InternetCash.postman_collection.json --working-dir Postman \
    --env-var baseUrl=http://localhost:5500 --env-var mailpitUrl=http://localhost:8030
API=http://localhost:5500 MAILPIT=http://localhost:8030 SQL_CONTAINER=icash-e2e-sqlserver-1 \
    API_CONTAINER=icash-e2e-api-1 OUT=test-results/endpoint-audit.json node audit/endpoint-audit.mjs
API=http://localhost:5500 MAILPIT=http://localhost:8030 SQL_CONTAINER=icash-e2e-sqlserver-1 \
    node Backend/tests/concurrency/concurrency-check.mjs
docker compose -p icash-e2e --env-file audit/final.env -f docker-compose.yml -f e2e/compose.e2e.yml down -v
```

**Solo entornos aislados.** Estas suites crean usuarios, bloquean cuentas y restablecen contraseñas:

- El E2E se niega a ejecutarse contra :4200 o :4300, y la batería contra :5000 o :5100, salvo `ALLOW_SHARED_ENV=1`.
- La batería reinicia el contenedor del API para comprobar la persistencia.

## Integración continua

Los workflows de GitHub Actions están en `.github/workflows/`. Ejecutan los mismos niveles que el runner, más el
análisis estático y la revisión de dependencias.

```mermaid
flowchart LR
    subgraph ci["ci.yml (push a main y feat/**, PR, manual)"]
        B["backend<br/>restore · dotnet format · build -warnaserror<br/>unitarias · integración (Testcontainers)<br/>NuGet vulnerables"]
        F["frontend<br/>npm ci · tsc · Vitest · check:arch<br/>build · npm audit --omit=dev (bloqueante)"]
        S["stack<br/>npm audit del E2E<br/>node scripts/test-all.mjs stack"]
        B --> S
        F --> S
    end
    Q["codeql.yml<br/>C# y TypeScript, security-and-quality<br/>push, PR y semanal"]
    D["dependency-review.yml (PR)<br/>vulnerabilidades altas, GPL/AGPL"]
    DB["dependabot.yml<br/>NuGet, npm, Docker, Actions"]
```

| Workflow | Qué bloquea | Artefactos |
|---|---|---|
| `ci.yml`, job `backend` | Formato o analizadores (`dotnet format --verify-no-changes`), cualquier advertencia de compilación, pruebas fallidas, paquetes NuGet vulnerables (incluidos los transitivos) | Resultados `.trx` |
| `ci.yml`, job `frontend` | Errores de tipos, pruebas, reglas de arquitectura, build, vulnerabilidades altas en las dependencias de producción. El `npm audit` completo se informa sin bloquear ([riesgo aceptado](SECURITY.md#riesgos-aceptados)) | — |
| `ci.yml`, job `stack` | Vulnerabilidades altas en las dependencias del E2E y cualquier fallo del stack: E2E, Newman, batería de endpoints o concurrencia | `test-results/`, informe HTML de Playwright, trazas |
| `codeql.yml` | Avisos de CodeQL, según la configuración de protección de rama | Alertas en la pestaña Security |
| `dependency-review.yml` | PR que añaden dependencias con vulnerabilidades altas o licencias GPL/AGPL | — |

Criterios de diseño:

- Las acciones están fijadas por SHA, con la versión en un comentario, para que una etiqueta movida no cambie lo que
  se ejecuta. Dependabot las mantiene al día.
- Permisos mínimos: `contents: read` (y `security-events: write` solo en CodeQL).
- `concurrency` cancela las ejecuciones anteriores de la misma rama.
- Las versiones de .NET (10.0.405) y Node (22.23.5) coinciden con las imágenes Docker.

**Estado de la verificación.** Los tres workflows y la configuración de Dependabot pasan `actionlint` 1.7.12 sin
avisos. Cada paso se ejecutó en local con los mismos comandos (el runner, `dotnet format`, el build con
`-warnaserror`, `npm audit`). **No se han ejecutado en GitHub:** exige publicar el repositorio, y el encargo no lo
autoriza sin aprobación. Tampoco se usó `act`, porque no está instalado y emularía mal Testcontainers dentro de
Docker. La primera ejecución autorizada en GitHub es la prueba pendiente de este nivel.

## Diseño del E2E

- **Cadena de proyectos.** `auth → admin → manager → cashier → reports → account → responsive`. Cada proyecto depende del anterior, con un worker y sin reintentos. Un reintento ocultaría pruebas inestables, y la regla del proyecto es registrar resultados reales.
- **Mundo compartido.** `01-auth` crea un identificador de ejecución, y cada spec deja en `e2e/.run/world.json` lo que crea: usuarios, caja, servicios, cliente, contrato, pago, etc. Así, las pruebas del cajero operan con los usuarios que dio de alta el administrador desde la interfaz, no con datos sembrados. Se puede repetir la suite sobre el mismo stack: todos los datos llevan el sufijo de la ejecución.
- **Una sesión por archivo** (`journey()`, modo serie). Tras cada paso se comprueba que no hubo errores de JavaScript ni respuestas HTTP inesperadas (4xx/5xx). El único 4xx esperado siempre es el 401 de `/api/auth/refresh` sin sesión. Una prueba negativa que provoca un 4xx lo declara con `allowHttp`. Si algo falla, se adjuntan una captura y la traza.
- **Descargas reales.** Se guarda el archivo y se verifica su contenido: firma `%PDF`, cabecera del CSV, ZIP del XLSX.
- **Zona horaria.** El frontend calcula el día de negocio en la zona del negocio, sea cual sea la del navegador. `dates.spec.ts` lo prueba con el navegador en UTC, Argentina y Ecuador, con el reloj fijado a las 04:55 UTC. Además, el E2E completo pasó con el navegador en `Pacific/Honolulu` ([evidencia](evidence/phase12/frontend-business-date.txt)). El navegador emula la zona del negocio (`timezoneId`, `BUSINESS_TZ`, por defecto `America/Guayaquil`), y las fechas que calculan las pruebas salen de `businessToday()`. El frontend toma «hoy» del reloj del navegador. El runner de CI está en UTC: sin esta emulación, entre las 19:00 y las 24:00 de Ecuador la fecha del navegador sería la del día siguiente. Así falló la ejecución 51899114556 de GitHub Actions (42 pasadas, 1 fallida, 10 sin ejecutar; [evidencia](evidence/phase12/e2e-ci-timezone-failure.txt)).
- **Límites de peticiones.** `e2e/compose.e2e.yml` sube solo tres límites del stack de pruebas: inicio de sesión, recuperación y cargas masivas. Los límites de producción cortarían con 429 una segunda ejecución desde la misma IP, que es el comportamiento correcto en producción. Los limitadores siguen cubiertos por `RateLimitingTests` (integración): inicio de sesión, recuperación, cabeceras reenviadas falsificadas y cargas masivas.

Esta suite sustituye al recorrido funcional de v1 (`audit/e2e`, `MODE=full`). `audit/e2e` conserva `MODE=screens` para generar capturas.

## Cambios de expectativas y su justificación

En la fase 9, la batería de endpoints y la prueba de concurrencia volvieron a ejecutarse por primera vez desde la fase 4. Sobre el stack v2, la batería falló 24 de 1030 verificaciones y la prueba de concurrencia abortó en el primer cierre de caja. Cada fallo se revisó antes de cambiar la prueba; todos venían de cambios de contrato hechos a propósito y documentados:

| Fallo | Causa | Decisión |
|-------|-------|----------|
| El mensaje de cuenta bloqueada y el de O7 «no coinciden» | Desde la fase 4 los errores son ProblemDetails ([ADR 0005](adr/0005-error-contract.md)) y el texto va en `detail`. El API devolvía el mensaje correcto, pero la prueba leía `message` | Leer `detail` |
| Carga masiva: 400 «el archivo no debe incluir contraseñas» | Fase 5 ([ADR 0006](adr/0006-background-imports.md), hallazgo B8): los archivos ya no traen contraseñas. Cada usuario la establece por correo | CSV sin contraseña. Se añadió una verificación nueva: un archivo con columna de contraseña da 400 y no crea nada |
| Carga masiva: 202 en lugar de 200 | Fase 5: las cargas son asíncronas (202 + trabajo en `/api/imports/{id}`) | Esperar a que termine el trabajo y verificar filas creadas y fallidas, el detalle de errores y el CSV de errores |
| Reenviar el mismo archivo | Fase 5: idempotencia por usuario y SHA-256; devuelve el trabajo existente (200) | Verificar que el id del trabajo es el mismo y que no hay duplicados |
| CSV con solo la cabecera: 202 en lugar de 400 | ADR 0006: la recepción valida tamaño, firma y cabeceras; las filas las cuenta el trabajo | Verificar que el trabajo termina `Failed` con «El archivo no contiene filas de datos.» y no crea nada. Mejora posible: rechazarlo en la recepción leyendo una fila |
| «Contraseñas como hash BCrypt» | Los usuarios cargados en lote guardan el marcador `!` (`User.NoPassword`) hasta establecer su contraseña: no es texto plano ni sirve para iniciar sesión | Aceptar BCrypt o `!`, y comprobar explícitamente el marcador en los usuarios cargados |
| 429 en cargas masivas | Límite de producción de 5 por minuto y usuario; la batería envía unas 12 | Subir ese límite solo en `compose.e2e.yml` |
| 9 endpoints fuera de la matriz de roles | Endpoints nuevos de las fases 6 a 8 | Añadirlos a la matriz y crear la sección 12b con datos reales (ver debajo) |
| Concurrencia: 400 al cerrar caja | Fase 8 (`feat!`): cerrar caja es un arqueo y exige el efectivo contado | Enviar `declaredCash` y la observación |
| Concurrencia: no encontraba el correo de recuperación | El correo sale de una cola en segundo plano (`EmailQueue`); el script leía el buzón una sola vez. El correo sí llegaba | Esperar hasta 15 s en Mailpit, como ya hacen Newman y Playwright |

Revisión de las alertas de CodeQL en el PR de entrega:

| Prueba | Cambio | Justificación |
|-------|-------|----------|
| `EmailMaskingTests` (4 casos) | Sustituida por `EmailLogPrivacyTests` (3 pruebas) | La máscara dejaba la primera letra y el dominio completo, y CodeQL lo señaló como dato privado. Los logs ya no llevan el destinatario, así que `EmailAddressMasking` dejó de usarse y se eliminó. La prueba nueva exige más: captura los logs de las dos colas y del despachador (incluido un reintento) y comprueba que no aparecen ni el nombre ni el dominio. Control negativo: devolver el destinatario al log de cola llena la hace fallar. Además destapó que el aviso de cola llena nunca se registraba (`DropWrite` hace que `TryWrite` devuelva `true` al descartar) |
| `ExpiredTokenCleanupTests` | Sin `ExpiredTokenCleanupService` en su fábrica; mismas aserciones | El servicio purga al arrancar en paralelo con la prueba. Si su ciclo caía entre la inserción de los trabajos y la de sus errores, la segunda violaba `FK_importjoberror_importjob_importjob_importjobid` (fallo en CI). Reproducido ejecutando el purgado entre los dos `SaveChanges`. Las pruebas llaman al purgador directamente |
| `05-reports` (resumen diario y exportaciones) | La fecha de «hoy» se calcula con `businessToday()` en la zona del negocio, no con la zona del proceso de Node; el navegador emula esa zona | Fallo en CI, que está en UTC, a las 23:55 de Ecuador ([evidencia](evidence/phase12/e2e-ci-timezone-failure.txt)). Las aserciones no cambian: el resumen del día del negocio debe contener los cobros del recorrido |
| `AdminAuditComponent` (rango de la auditoría) | Ninguna aserción cambia. El spec fija el navegador en `America/Guayaquil` antes de cada prueba, y una prueba nueva repite el rango con el navegador en UTC y en Argentina | `toUtcRange` convierte ahora los días con la zona del negocio. La expectativa original compara con la medianoche local, que solo coincide con la de Ecuador si el proceso está en esa zona: sin fijarla, la prueba dependería del equipo (en CI, UTC) |
| `06-account` (recuperación) | Antes de consultar Mailpit se comprueba que la dirección tenga la forma que genera `newWorld()` | CodeQL «File data in outbound network request»: la dirección se lee de `.run/world.json`. Es una comprobación añadida; no se quitó ninguna |

La sección 12b de la batería verifica con datos reales el comprobante de un pago anulado, el orden del historial, el
arqueo y las sesiones de caja, los ingresos del día y la exportación con su límite de 93 días y su registro en
auditoría. Un cambio de expectativa posterior se añade a esta tabla con su causa.

## Limitaciones conocidas

- **Horas mostradas.** Las horas de pagos, sesiones y auditoría se muestran en la zona del equipo del usuario (`UtcDatesInterceptor` y el pipe `date`). El día de negocio no depende de ella (`shared/utils/dates.ts`), pero un usuario con el equipo en otra zona ve esas horas en su hora local.
- **Un solo navegador.** El E2E corre en Chrome de escritorio con viewports móviles emulados. No se probó en Firefox, Safari ni en dispositivos reales.
- **Accesibilidad.** Lighthouse (`audit/a11y/a11y.mjs`) solo mide login, inicio, caja y caja en operación (100 en las cuatro). Las de arqueo, ingresos, historial, exportación y auditoría no tienen medición Lighthouse. El E2E sí prueba su manejo con teclado donde aplica (cerrar diálogos con Escape, foco tras las descargas).
- **Capturas.** El modo de capturas (`audit/e2e`, `MODE=screens`) no se portó a Playwright Test. Sigue siendo un script aparte y no forma parte del runner.
- **Rendimiento.** No se mide en este runner. Las mediciones de carga y concurrencia están en [`PERFORMANCE.md`](PERFORMANCE.md).
- **Límites de peticiones.** El stack de pruebas sube tres límites (ver «Diseño del E2E»). Su comportamiento de producción solo lo verifican las pruebas de integración.
- **Tiempo de integración.** La integración tarda unos 5 minutos porque cada clase crea su base de datos y aplica las migraciones. No se paralelizó entre colecciones para no competir por el mismo contenedor de SQL Server.
- **CI sin ejecutar en GitHub.** Los workflows están validados con `actionlint`, y sus pasos se ejecutaron en local, pero no en GitHub (ver «Integración continua»).
