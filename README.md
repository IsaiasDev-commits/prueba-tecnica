# InternetCash 2.0: gestión de caja para un proveedor de internet

Sistema de caja y atención al cliente para un proveedor de internet:

- turnos por tipo de atención y cajas con cajeros asignados;
- clientes, contratos, pagos con comprobante, cambios de servicio y cancelaciones;
- arqueo de caja, reportes, auditoría y cargas masivas.

Tres perfiles: **administrador**, **gestor** y **cajero**.

**Stack:** .NET 10 (arquitectura Onion) · EF Core 10 · SQL Server 2022 · Angular 21 (standalone) · Bootstrap 5 ·
Docker Compose · GitHub Actions.

La versión 2 es una refactorización integral de la prueba técnica original (v1, etiqueta `v1.0-evaluacion`): arquitectura,
seguridad, cargas masivas, rendimiento, concurrencia, UX, funcionalidades de MVP, pruebas y despliegue. El
recorrido fase a fase y su evidencia están en [`docs/REFACTOR_PLAN.md`](docs/REFACTOR_PLAN.md), y los cambios
resumidos en [`CHANGELOG.md`](CHANGELOG.md).

## Inicio rápido (Docker)

Requisitos: Docker Desktop (o Docker Engine con Compose v2.24 o posterior) y los puertos 4200, 5000, 8025, 1025 y
1433 libres. No hace falta .NET ni Node.js en la máquina.

```bash
docker compose up -d --build
docker compose ps        # sqlserver, mailpit, api y web en estado "healthy"
```

| Servicio | URL |
|---|---|
| Aplicación | http://localhost:4200 |
| API y Swagger (solo en Development) | http://localhost:5000/swagger, también http://localhost:4200/swagger |
| Mailpit (correos de invitación y recuperación) | http://localhost:8025 |
| SQL Server | `localhost,1433`, usuario `sa` |

Al arrancar, la API aplica las migraciones (tablas, catálogos, menú por rol y procedimientos almacenados) y crea el
administrador inicial y un catálogo de servicios y cajas.

**Credenciales de desarrollo:** `admin2025` / `Admin2025`. Son públicas, igual que la contraseña de `sa` y la clave
JWT de `docker-compose.yml`. Con cualquier entorno distinto de Development, la API **se niega a arrancar** si detecta
alguna de ellas. Para un servidor, siga [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md): perfil `compose.prod.yml`,
secretos obligatorios, logins de base de datos separados, proxy TLS y respaldos.

### Flujo sugerido

1. **Administrador:**
   - crea gestores y cajeros, a mano o con una carga masiva que envía invitaciones por correo;
   - crea cajas, servicios y formas de pago;
   - revisa el dashboard, los ingresos diarios y la auditoría.
2. **Gestor:**
   - asigna cajeros a las cajas (máximo 2 por caja);
   - genera turnos (`AC0001`, `PS0001`…).
3. **Cajero:**
   - abre una caja con su fondo inicial (uso exclusivo);
   - llama un turno y busca o registra al cliente;
   - contrata, cobra (y descarga el comprobante PDF), cambia el servicio o la forma de pago, cancela o registra una
     atención general;
   - cierra la caja con el arqueo: efectivo declarado frente al esperado.

## Funcionalidades

| Área | Qué incluye |
|---|---|
| Usuarios y acceso | Alta, aprobación de los usuarios registrados por un gestor, roles, bloqueo tras 3 intentos, recuperación de contraseña por correo, sesión única con renovación segura |
| Caja | Asignación de cajeros, apertura exclusiva, cola de turnos, operaciones con bloqueo transaccional, arqueo al cierre |
| Clientes y contratos | Búsqueda paginada, ficha e historial completo (contratos, cambios, pagos, atenciones), contratación, cambio de servicio, cambio de forma de pago, cancelación |
| Pagos | Cobro idempotente (sin duplicados ante reintentos), comprobante PDF, anulación con motivo (administrador) |
| Reportes | Dashboard operativo, ingresos diarios por caja, cajero y forma de pago, exportación CSV y XLSX de pagos y turnos |
| Auditoría | Registro de solo inserción de las acciones administrativas y financieras, con consulta y filtros |
| Cargas masivas | Usuarios y clientes desde CSV o XLSX (hasta 100 000 filas), en segundo plano, con progreso, reporte de errores e idempotencia por archivo ([`docs/BULK_IMPORTS.md`](docs/BULK_IMPORTS.md)) |

## Estructura del repositorio

| Ruta | Contenido |
|---|---|
| `Backend/` | API .NET 10: `src/` (Domain, Application, Infrastructure, Api), `tests/` (unitarias, integración con SQL Server real y la prueba de concurrencia contra el stack), `Database/StoredProcedures.sql` |
| `Frontend/` | Angular 21 standalone: `core/`, `shared/`, `features/` (carga diferida por perfil), `nginx.conf` |
| `e2e/` | E2E Playwright Test de los tres perfiles |
| `Postman/` | Colección Postman (190 peticiones) y archivos de ejemplo para la carga masiva |
| `audit/` | Batería de endpoints (1104 comprobaciones), accesibilidad, capturas y entornos aislados |
| `scripts/` | `test-all.mjs` (runner de todas las suites), `db/` (logins, respaldo y restauración) |
| `docker-compose.yml`, `compose.prod.yml` | Desarrollo y superposición de producción |
| `.github/` | Workflows de CI, CodeQL, Dependency Review y Dependabot |
| `docs/` | Documentación (ver abajo), ADR y evidencia por fase |

## Documentación

| Documento | Contenido |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Capas, puertos, canal de una petición, servicios en segundo plano, garantías de las operaciones de caja, frontend |
| [`docs/DATABASE.md`](docs/DATABASE.md) | Modelo de entidades, índices, procedimientos, concurrencia, migraciones, retención |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Controles, hallazgos corregidos y riesgos aceptados |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Despliegue en un servidor, TLS, actualización y vuelta atrás, respaldos, monitorización |
| [`docs/TESTING.md`](docs/TESTING.md) | Niveles de prueba, cómo ejecutarlos, último resultado y CI |
| [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) | Mediciones antes y después, y su metodología |
| [`docs/BULK_IMPORTS.md`](docs/BULK_IMPORTS.md) | Formato, límites, funcionamiento y mediciones de las cargas masivas |
| [`docs/adr/`](docs/adr/) | Decisiones de arquitectura (0001–0010) con sus alternativas descartadas |
| [`docs/TECHNICAL_DEFENSE.md`](docs/TECHNICAL_DEFENSE.md) | Cada decisión explicada con enlaces verificados al código: recorrido Angular → SQL Server, POO y SOLID, concurrencia, preguntas de entrevista |
| [`docs/REFACTOR_REPORT.md`](docs/REFACTOR_REPORT.md) | Informe final: criterios de aceptación con su evidencia, estado de cada hallazgo y limitaciones |
| [`docs/REFACTOR_PLAN.md`](docs/REFACTOR_PLAN.md) | Auditoría inicial, plan por fases y registro de avance con evidencia |
| [`CLAUDE.md`](CLAUDE.md) | Guía para trabajar en el repositorio con asistentes de código |

`FINAL_REPORT.md`, `AUDIT_REPORT.md` y `PLAN.md` son los informes de la versión 1 y se conservan sin cambios.

## Desarrollo sin Docker

- **Backend:** SDK de .NET 10 y un SQL Server en `localhost:1433` (`docker compose up -d sqlserver mailpit`). Después,
  `dotnet run --project Backend/src/InternetCash.Api`. Sin el SDK instalado, `./dn.sh <comando>` ejecuta el SDK
  oficial en un contenedor, por ejemplo `./dn.sh dotnet test InternetCash.sln`.
- **Frontend:** `cd Frontend && npm ci && npm start` → http://localhost:4200. El proxy envía `/api` a
  `localhost:5000`.

## Pruebas

```bash
node scripts/test-all.mjs backend frontend stack     # todo: compila, prueba y levanta un stack limpio aislado
```

| Nivel | Qué cubre |
|---|---|
| Backend | Unitarias (dominio, servicios, reglas de arquitectura) e integración sobre SQL Server 2022 real con Testcontainers |
| Frontend | Vitest (componentes, fachadas, estado, interceptores), tipos, reglas de arquitectura y build de producción |
| Stack | E2E Playwright de los 3 perfiles, Newman, batería de 100 endpoints y concurrencia real |

El último resultado, el detalle de cada suite y cómo ejecutarlas por separado están en
[`docs/TESTING.md`](docs/TESTING.md). Las suites de stack solo se ejecutan contra entornos aislados: se niegan a
tocar los de desarrollo y demostración.

> En Windows, `ng test` debe ejecutarse desde una ruta con la unidad en mayúscula (`C:\...`), o con el runner, que ya
> lo hace así.

## CRUD por tabla (requisito del enunciado)

| Tabla | Crear | Leer | Actualizar | Eliminar | Endpoints |
|---|:-:|:-:|:-:|:-:|---|
| `user` | ✔ | ✔ | ✔ (más estado, aprobar y rechazar) | ✔ lógico | `/api/users` (más `/bulk`, `/pending`) |
| `client` | ✔ | ✔ | ✔ (más estado) | ✔ lógico | `/api/clients` (más `/{id}/history`, `/by-identification`, `/bulk`) |
| `cash` | ✔ | ✔ | ✔ | ✔ lógico | `/api/cashes` (más `/open`, `/close`, `/mine`, `/session`) |
| `usercash` | ✔ | ✔ | — ¹ | ✔ | `/api/cashes/{id}/users` |
| `turn` | ✔ | ✔ | ✔ (reasignar, llamar, finalizar, anular) | ✔ lógico | `/api/turns` |
| `service`, `device` | ✔ | ✔ | ✔ | ✔ lógico | `/api/services`, `/api/services/{id}/devices` |
| `contract` | ✔ | ✔ | ✔ (cambio de servicio, de forma de pago, cancelación) | ✔ lógico | `/api/contracts` |
| `payments` | ✔ | ✔ | — ² | Anulación con motivo ² | `/api/payments` (más `/{id}/receipt`, `/{id}/void`) |
| `attention` | ✔ | ✔ | — ³ | ✔ lógico | `/api/attentions` |
| `methodpayment`, `attentiontype` | ✔ | ✔ | ✔ | ✔ lógico | `/api/method-payments`, `/api/attention-types` |
| `rol`, `userstatus`, `attentionstatus`, `statuscontract` | — ⁴ | ✔ | — ⁴ | — ⁴ | `/api/catalogs/*` |

1. `usercash` es una relación con clave compuesta y sin atributos editables: se asigna o se retira.
2. Un pago es un registro financiero. No se edita ni se borra: un administrador lo anula indicando el motivo, y la
   anulación queda registrada (quién, cuándo y por qué) y auditada.
3. Una atención es la bitácora de lo realizado en un turno. No se edita, para conservar la trazabilidad.
4. Roles y estados son códigos fijos de los que depende la lógica. Son de solo lectura y llegan con las migraciones.

Las tablas `usersession`, `refreshtoken`, `passwordreset`, `userinvitation`, `cashsession`, `auditlog`,
`importjob`, `importjoberror`, `menu` y `rolmenu` no están en el esquema del enunciado. Son internas y se gestionan
mediante sus flujos ([`docs/DATABASE.md`](docs/DATABASE.md)).

## Entorno de demostración

Es un proyecto Docker aparte (otra red, otra base de datos y otros puertos) con datos ficticios de una empresa
ecuatoriana de telecomunicaciones:

```bash
docker compose -p internetcash-demo --env-file demo/demo.env up -d --build
node demo/seed-demo.mjs        # carga los datos a través de la API (una sola vez)
```

- **URLs:** aplicación en http://localhost:4300, API en http://localhost:5100/swagger y Mailpit en
  http://localhost:8026.
- **Usuarios:**
  - administrador: `admin2025` / `Admin2025`;
  - gestores: `msalazar01`, `dpazmino02`;
  - cajeros: `cvelez01`, `jandrade02`, `pcedeno03`.

  La contraseña de gestores y cajeros es `Demo2025X`. Son contraseñas públicas, solo de demostración.
- **Datos:** las cédulas tienen un dígito verificador inválido a propósito, para que no coincidan con personas
  reales.
- **Eliminar el entorno:** `docker compose -p internetcash-demo --env-file demo/demo.env down -v`.
