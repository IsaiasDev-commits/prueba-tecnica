# AUDIT_REPORT — Auditoría de endpoints de InternetCash

Fecha de ejecución: 2026-12-04 (UTC). Alcance: los 85 endpoints de la API REST (.NET 10 + EF Core 10 + SQL Server 2022),
probados contra la **API real y SQL Server en Docker, sin mocks**, sobre una **base de datos de auditoría separada**.
Las tablas de inventario, cobertura y detalle (secciones 3, 9 y anexo A) se generan desde la evidencia JSON con
`node audit/build-report.mjs`; no se escribieron a mano.

---

## 1. Resumen ejecutivo

| Suite | Antes de las correcciones | Tras la 1.ª fase | **Definitivo** (fase 2 + integración final, sección 12) |
|---|---|---|---|
| Batería de auditoría `audit/endpoint-audit.mjs` (API real + SQL Server) | 971 verificaciones · 949 OK · **22 fallas** | 976 · 976 OK | **998 · 998 OK · 0 fallas** |
| Newman (colección Postman) | 141 peticiones · 191 aserciones · 0 fallas | 165 · 221 · 0 fallas | **177 · 236 · 0 fallas** |
| Concurrencia `Backend/tests/concurrency/concurrency-check.mjs` | 14/14 OK | 14/14 OK | **14/14 OK** |
| xUnit (`./dn.sh dotnet test InternetCash.sln`) | 65/65 OK | 71/71 OK | **76/76 OK** |
| Frontend vitest (`npx ng test --watch=false`) | — | 14/14 OK | **14/14 OK** |
| E2E en Chrome (`audit/e2e`) | — | — | **59/59 pasos · 0 errores de consola inesperados** |

Se encontraron y corrigieron **10 defectos reales** (sección 5), entre ellos uno de **seguridad alta**: el bloqueo por
3 intentos fallidos podía evadirse enviando contraseñas incorrectas en paralelo (8 intentos simultáneos dejaban al
usuario activo con `failedattempts = 1`). De las 22 fallas iniciales, 21 corresponden a esos defectos (o a sus efectos
en las verificaciones de integridad) y 1 fue un error del propio script (fecha UTC sin "Z", ver O1); se corrigió el script.

Las suites "antes" corrieron contra el código original; las "después", contra el código corregido en un entorno
recreado desde cero (volumen nuevo de SQL Server).

---

## 2. Alcance, entorno y método

**Entornos Docker** (ninguno toca los datos de desarrollo `internetcash` :5000 ni de demostración `internetcash-demo` :5100):

| Proyecto Docker | Uso | Puertos (API / SQL / Mailpit) |
|---|---|---|
| `internetcash-audit` (`audit/audit.env`) | Línea base y ejecución "antes" | 5200 / 1435 / 8027 |
| `icash-auditfinal` (archivo de entorno temporal, mismos valores con otros puertos) | Ejecución final "después" | 5300 / 1436 / 8028 |

Cada proyecto Docker tiene su propia red y su propio volumen de SQL Server (`<proyecto>_sqldata`), es decir, una base de
datos `InternetCash` independiente creada por las migraciones al arrancar. La ejecución final se trasladó a un segundo
entorno privado porque durante la auditoría **otra sesión de trabajo activa en este mismo proyecto recreó y reinició el
contenedor `internetcash-audit-api-1`** mientras corrían las pruebas (eventos Docker `kill/destroy/rename/start` y
`restart` no emitidos por esta auditoría); ver sección 11.

**Método.** La batería `audit/endpoint-audit.mjs` (Node 22, `fetch` nativo) ejecuta 17 bloques:

1. Matriz de autenticación y roles de los 85 endpoints: sin token → 401; cada rol (Administrador, Gestor, Cajero) contra
   cada endpoint con ids inexistentes y cuerpos vacíos (sin efectos laterales): rol no autorizado → 403, autorizado → ni
   401/403 ni 5xx. El inventario de la matriz se compara automáticamente con `swagger.json`.
2. JWT: sin esquema Bearer, mal formado, payload manipulado (rol → ADMINISTRADOR), firmado con otra clave, `alg: none`,
   expirado, emisor/audiencia incorrectos, `sid` inexistente o de otro usuario, revocado por nuevo login, por logout, por
   cambio de rol/contraseña, por desactivación, bloqueo, eliminación y por restablecimiento de contraseña.
3. a 14. Escenarios funcionales por recurso: válidos, vacíos, nulos, longitudes mínimas/máximas y ±1, formatos
   incorrectos, tipos incorrectos, JSON mal formado, duplicados, ids inexistentes, eliminaciones lógicas, recursos de
   otros usuarios, inyección SQL y XSS controlados, concurrencia (peticiones `Promise.all`) y comprobación de
   persistencia en SQL Server con `sqlcmd` dentro del contenedor.
15. Invariantes globales de integridad en la BD (máx. 2 cajeros por caja, una sesión de caja abierta, códigos de turno
    únicos, cadena SUS→REN con misma fecha fin, montos > 0, hashes, SP existentes…).
16. Persistencia tras `docker restart` de la API (datos, sesión JWT y sesión de caja persisten; un JWT revocado sigue revocado).
17. Ninguna respuesta 5xx en toda la batería.

Los JWT manipulados/expirados se firman con la clave **pública de desarrollo** de `docker-compose.yml`; un token de
control re-firmado y vigente devuelve 200, lo que demuestra que los 401 se deben a la expiración/manipulación y no al
método de firma del script.

---

## 3. Inventario de endpoints (Swagger ↔ controladores ↔ auditoría ↔ Postman)

Fuente: `GET /swagger/v1/swagger.json` (guardado en `audit/evidence/swagger.json`), contrastado con los atributos
`[Route]`, `[Http*]` y `[Authorize(Roles=…)]` de `Backend/src/InternetCash.Api/Controllers/*.cs`. Los roles de la tabla
son los **observados** en la matriz de autorización (coinciden con los atributos de los controladores).

<!-- GEN:TOTALES:INICIO -->
- Endpoints en Swagger: **85**; con escenarios en la auditoría: **85**; con al menos una petición en Postman: **85**.
- Verificaciones de la auditoría: **998** (OK **998**, fallas **0**), de ellas 827 comparan código HTTP esperado/obtenido y 171 verifican contenido, base de datos o invariantes.
- Colección Postman: **177** peticiones.
- Ejecución: RUN `260318`, 2026-12-11T18:38:15.113Z, API `http://localhost:5500`.
<!-- GEN:TOTALES:FIN -->

<!-- GEN:INVENTARIO:INICIO -->
| # | Método | Ruta | Roles autorizados | Escenarios auditoría | OK | Peticiones Postman |
|---|---|---|---|---:|---:|---:|
| 1 | GET | `/api/attentions` | Admin, Cajero | 6 | 6 | 2 |
| 2 | POST | `/api/attentions` | Cajero | 12 | 12 | 1 |
| 3 | GET | `/api/attentions/{id}` | Admin, Cajero | 7 | 7 | 1 |
| 4 | DELETE | `/api/attentions/{id}` | Admin | 6 | 6 | 1 |
| 5 | GET | `/api/attention-types` | Admin, Gestor, Cajero (autenticado) | 5 | 5 | 1 |
| 6 | POST | `/api/attention-types` | Admin | 12 | 12 | 1 |
| 7 | GET | `/api/attention-types/{id}` | Admin, Gestor, Cajero (autenticado) | 8 | 8 | 1 |
| 8 | PUT | `/api/attention-types/{id}` | Admin | 7 | 7 | 1 |
| 9 | DELETE | `/api/attention-types/{id}` | Admin | 7 | 7 | 1 |
| 10 | POST | `/api/auth/login` | Anónimo (público) | 48 | 48 | 12 |
| 11 | POST | `/api/auth/logout` | Admin, Gestor, Cajero (autenticado) | 4 | 4 | 3 |
| 12 | GET | `/api/auth/me` | Admin, Gestor, Cajero (autenticado) | 27 | 27 | 5 |
| 13 | POST | `/api/auth/forgot-password` | Anónimo (público) | 13 | 13 | 1 |
| 14 | POST | `/api/auth/reset-password` | Anónimo (público) | 10 | 10 | 2 |
| 15 | GET | `/api/cashes` | Admin, Gestor | 5 | 5 | 1 |
| 16 | POST | `/api/cashes` | Admin, Gestor | 10 | 10 | 5 |
| 17 | GET | `/api/cashes/{id}` | Admin, Gestor | 7 | 7 | 2 |
| 18 | PUT | `/api/cashes/{id}` | Admin, Gestor | 12 | 12 | 3 |
| 19 | DELETE | `/api/cashes/{id}` | Admin, Gestor | 8 | 8 | 1 |
| 20 | POST | `/api/cashes/{id}/users` | Admin, Gestor | 18 | 18 | 6 |
| 21 | DELETE | `/api/cashes/{id}/users/{userId}` | Admin, Gestor | 7 | 7 | 1 |
| 22 | GET | `/api/cashes/mine` | Cajero | 6 | 6 | 1 |
| 23 | GET | `/api/cashes/session` | Cajero | 7 | 7 | 1 |
| 24 | POST | `/api/cashes/{id}/open` | Cajero | 16 | 16 | 5 |
| 25 | POST | `/api/cashes/{id}/close` | Cajero | 8 | 8 | 3 |
| 26 | GET | `/api/catalogs/roles` | Admin, Gestor, Cajero (autenticado) | 6 | 6 | 1 |
| 27 | GET | `/api/catalogs/user-statuses` | Admin, Gestor, Cajero (autenticado) | 6 | 6 | 1 |
| 28 | GET | `/api/catalogs/attention-statuses` | Admin, Gestor, Cajero (autenticado) | 6 | 6 | 1 |
| 29 | GET | `/api/catalogs/contract-statuses` | Admin, Gestor, Cajero (autenticado) | 6 | 6 | 1 |
| 30 | GET | `/api/clients` | Admin, Cajero | 9 | 9 | 1 |
| 31 | POST | `/api/clients` | Cajero | 43 | 43 | 4 |
| 32 | GET | `/api/clients/{id}` | Admin, Cajero | 8 | 8 | 1 |
| 33 | PUT | `/api/clients/{id}` | Cajero | 9 | 9 | 1 |
| 34 | DELETE | `/api/clients/{id}` | Cajero | 8 | 8 | 1 |
| 35 | GET | `/api/clients/by-identification/{identification}` | Cajero | 9 | 9 | 1 |
| 36 | PATCH | `/api/clients/{id}/status` | Cajero | 8 | 8 | 2 |
| 37 | POST | `/api/clients/bulk` | Cajero | 10 | 10 | 3 |
| 38 | GET | `/api/contracts` | Admin, Cajero | 7 | 7 | 3 |
| 39 | POST | `/api/contracts` | Cajero | 20 | 20 | 2 |
| 40 | GET | `/api/contracts/{id}` | Admin, Cajero | 9 | 9 | 2 |
| 41 | DELETE | `/api/contracts/{id}` | Admin | 9 | 9 | 1 |
| 42 | POST | `/api/contracts/{id}/change-service` | Cajero | 19 | 19 | 1 |
| 43 | POST | `/api/contracts/{id}/change-payment-method` | Cajero | 13 | 13 | 1 |
| 44 | POST | `/api/contracts/{id}/cancel` | Cajero | 11 | 11 | 1 |
| 45 | GET | `/api/dashboard/users` | Admin | 12 | 12 | 3 |
| 46 | GET | `/api/dashboard/operations` | Admin | 18 | 18 | 2 |
| 47 | GET | `/api/home/summary` | Admin, Gestor, Cajero (autenticado) | 13 | 13 | 3 |
| 48 | GET | `/api/menu` | Admin, Gestor, Cajero (autenticado) | 13 | 13 | 1 |
| 49 | GET | `/api/method-payments` | Admin, Gestor, Cajero (autenticado) | 5 | 5 | 1 |
| 50 | POST | `/api/method-payments` | Admin | 11 | 11 | 2 |
| 51 | GET | `/api/method-payments/{id}` | Admin, Gestor, Cajero (autenticado) | 7 | 7 | 1 |
| 52 | PUT | `/api/method-payments/{id}` | Admin | 8 | 8 | 1 |
| 53 | DELETE | `/api/method-payments/{id}` | Admin | 8 | 8 | 1 |
| 54 | GET | `/api/payments` | Admin, Cajero | 6 | 6 | 2 |
| 55 | POST | `/api/payments` | Cajero | 23 | 23 | 3 |
| 56 | GET | `/api/payments/{id}` | Admin, Cajero | 7 | 7 | 1 |
| 57 | DELETE | `/api/payments/{id}` | Admin | 7 | 7 | 1 |
| 58 | GET | `/api/services` | Admin, Gestor, Cajero (autenticado) | 7 | 7 | 1 |
| 59 | POST | `/api/services` | Admin | 23 | 23 | 4 |
| 60 | GET | `/api/services/{id}` | Admin, Gestor, Cajero (autenticado) | 7 | 7 | 1 |
| 61 | PUT | `/api/services/{id}` | Admin | 9 | 9 | 1 |
| 62 | DELETE | `/api/services/{id}` | Admin | 8 | 8 | 1 |
| 63 | GET | `/api/services/{id}/devices` | Admin, Gestor, Cajero (autenticado) | 5 | 5 | 1 |
| 64 | POST | `/api/services/{id}/devices` | Admin | 8 | 8 | 1 |
| 65 | PUT | `/api/services/{id}/devices/{deviceId}` | Admin | 7 | 7 | 1 |
| 66 | DELETE | `/api/services/{id}/devices/{deviceId}` | Admin | 6 | 6 | 1 |
| 67 | GET | `/api/turns` | Admin, Gestor, Cajero (autenticado) | 11 | 11 | 1 |
| 68 | POST | `/api/turns` | Admin, Gestor | 30 | 30 | 8 |
| 69 | GET | `/api/turns/{id}` | Admin, Gestor, Cajero (autenticado) | 8 | 8 | 4 |
| 70 | PUT | `/api/turns/{id}` | Admin, Gestor | 12 | 12 | 3 |
| 71 | DELETE | `/api/turns/{id}` | Admin, Gestor | 8 | 8 | 1 |
| 72 | GET | `/api/turns/queue/{cashId}` | Cajero | 7 | 7 | 1 |
| 73 | POST | `/api/turns/{id}/call` | Cajero | 13 | 13 | 4 |
| 74 | POST | `/api/turns/{id}/finish` | Cajero | 10 | 10 | 2 |
| 75 | POST | `/api/turns/{id}/cancel` | Admin, Gestor, Cajero (autenticado) | 12 | 12 | 2 |
| 76 | GET | `/api/users` | Admin, Gestor | 14 | 14 | 1 |
| 77 | POST | `/api/users` | Admin, Gestor | 48 | 48 | 9 |
| 78 | GET | `/api/users/pending` | Admin, Gestor | 10 | 10 | 1 |
| 79 | GET | `/api/users/{id}` | Admin, Gestor | 10 | 10 | 2 |
| 80 | PUT | `/api/users/{id}` | Admin | 16 | 16 | 2 |
| 81 | DELETE | `/api/users/{id}` | Admin | 10 | 10 | 1 |
| 82 | PATCH | `/api/users/{id}/status` | Admin | 14 | 14 | 2 |
| 83 | POST | `/api/users/{id}/approve` | Admin | 10 | 10 | 2 |
| 84 | POST | `/api/users/{id}/reject` | Admin | 8 | 8 | 1 |
| 85 | POST | `/api/users/bulk` | Admin, Gestor | 17 | 17 | 3 |
<!-- GEN:INVENTARIO:FIN -->

---

## 4. Comparación con la colección Postman y el PDF

- **Swagger vs. controladores:** 85 = 85; no hay endpoints ocultos ni rutas en Swagger sin controlador.
- **Colección Postman original (HEAD):** 141 peticiones (2 a Mailpit) que cubrían los **85/85** endpoints, pero
  **60 endpoints con una sola petición** (normalmente el camino feliz) y solo 14 peticiones de escenarios negativos.
  Cobertura de endpoints completa, **cobertura de escenarios insuficiente**: no había pruebas de JWT manipulados o
  expirados, matriz de roles, límites de longitud, inyección, concurrencia ni integridad en BD.
- **Ampliación:** folder `15 Auditoría de endpoints: regresión de defectos corregidos` (24 peticiones, 30 aserciones)
  que reproduce cada defecto corregido y verifica la respuesta correcta; la batería `audit/endpoint-audit.mjs` cubre el
  resto de escenarios (976 verificaciones). Tras la ampliación quedan 53 endpoints con una sola petición en Postman:
  sus escenarios negativos están en la batería de auditoría, que es la herramienta adecuada para matrices y concurrencia.
- **PDF:** ver sección 8.

---

## 5. Errores encontrados y correcciones

| # | Severidad | Endpoint(s) | Defecto (evidencia "antes") | Corrección | Verificación "después" |
|---|---|---|---|---|---|
| H1 | Media | `POST /api/users/bulk`, `POST /api/clients/bulk` | Petición multipart sin archivo → **500** (`NullReferenceException` en `file.OpenReadStream()`; log de la API). | El parámetro pasa a `IFormFile?`; `BulkFile.Open` responde **400** con error de campo `file`. | Auditoría: matriz y "Sin archivo → 400" OK; Postman 15 (2 peticiones). |
| H2 | **Alta (seguridad)** | `POST /api/auth/login` | **Evasión del bloqueo por 3 intentos:** 8 contraseñas incorrectas simultáneas → 8 × 401 y el usuario quedó `ACT` con `failedattempts = 1` (actualización perdida). Permitía fuerza bruta ilimitada en ráfagas. | Los inicios de sesión de un mismo usuario se serializan: transacción + `SELECT … WITH (UPDLOCK, HOLDLOCK, ROWLOCK)` sobre su fila (`IStoredProcedures.LockUserAsync`), y el estado se lee después del bloqueo. | 8 simultáneas → 2 × 401 + 6 × 403 y usuario `BLO` (`failedattempts = 3`). Tras la fase 2 (sin enumeración): 8 × 401 genéricos y `BLO\|3`. |
| H3 | Media | `POST /api/auth/login` | **Sesión única no garantizada:** 6 logins correctos simultáneos → **4 sesiones activas y 4 JWT válidos**. | Misma serialización que H2 (el cierre de sesiones previas y la nueva sesión ocurren bajo el bloqueo). | 6 simultáneos → 1 sesión activa en BD y 1 JWT válido; invariante global "ningún usuario con >1 sesión activa" OK. |
| H4 | Media | `POST/PUT /api/services`, `POST /api/payments` | Montos que se redondean a 0: precio `0.001` → **201** con servicio a **0,00**; pago `0.001` → **201**, pago de **0,00** registrado con su atención. | Se valida el valor **ya redondeado** a 2 decimales (el que se almacena). | 0.001 → 400 en ambos; 10.256 → 10.26; invariantes "pagos > 0" y "precios > 0" OK. |
| H5 | Baja-Media | `POST/PUT /api/method-payments` | 6 altas simultáneas con la misma descripción → **6 formas de pago duplicadas** (sin índice único). | Índice único filtrado `IX_methodpayment_description` (`[isdeleted] = 0`) + 409 en la carrera. Migración `MethodPaymentUniqueDescription`, que antes da de baja lógica duplicados previos (conserva el de menor id). | 6 simultáneas → 1 en BD; la migración se aplicó sobre una BD que ya tenía los 6 duplicados (quedó 1 vigente y se creó el índice). |
| H6 | Media | `POST/PUT /api/services` | 6 altas simultáneas con el mismo nombre → **5 × 500** (violación del índice único no traducida). | `SaveUniqueAsync` traduce la violación de índice único a **409**. | 6 simultáneas → 1 × 201 + 5 × 409, sin 5xx. |
| H7 | Baja-Media (autorización) | `GET /api/turns/{id}` | Un cajero podía leer turnos de **cajas que no tiene asignadas** (200); el listado sí filtraba. | `GetAsync` aplica al cajero el mismo filtro por cajas asignadas → 404. | Auditoría y Postman 15: cajero → 404, gestor → 200. |
| H8 | Baja | `PUT /api/turns/{id}` | Reasignar un turno a una **caja sin cajeros** → 200 (turno huérfano); la creación sí lo impedía. | Misma regla que al crear → 400. | Auditoría y Postman 15 → 400. |
| H9 | Media (regla de caja) | `POST /api/turns/{id}/cancel` | Un **gestor/admin anulaba un turno EN ATENCIÓN** por un cajero (200) sin tener la caja, interfiriendo con su operación exclusiva. | Sin sesión de caja solo se anulan turnos `PEN`; un turno `EAT` solo lo anula el cajero que lo atiende. | Gestor sobre turno EAT → 400 y el turno sigue EAT; sobre PEN → 200. |
| H10 | Media (integridad de reportes) | `GET /api/dashboard/operations` | `IgnoreQueryFilters()` en la subconsulta de turnos se propagaba a **toda la consulta**: el dashboard mostraba **16 cajas (14 vigentes)**, **77 cajeros (70 vigentes)** y **9 pagos (7 no anulados)**, con importes inflados por pagos anulados (`audit/evidence/dashboard-before.json`). | Se elimina `IgnoreQueryFilters` de los turnos; "usuarios creados por gestor" (que sí incluye rechazados) se calcula en una consulta independiente. | Cajas, cajeros, importe total y usuarios creados = BD. |

Archivos modificados por las correcciones (diff real: +131 / −26 líneas en 12 archivos, más la migración y las pruebas nuevas):

- `Backend/src/InternetCash.Application/Services/AuthAppService.cs` (H2, H3)
- `Backend/src/InternetCash.Application/Services/CashAppService.cs` (`SessionTerminator.LockUserAsync`, H2/H3)
- `Backend/src/InternetCash.Application/Abstractions/Abstractions.cs`, `Backend/src/InternetCash.Infrastructure/Persistence/StoredProcedures.cs` (`LockUserAsync`)
- `Backend/src/InternetCash.Api/Controllers/UsersAndClientsControllers.cs` (H1)
- `Backend/src/InternetCash.Application/Services/CatalogAppServices.cs` (H4 servicios, H5, H6)
- `Backend/src/InternetCash.Application/Services/PaymentAppService.cs` (H4 pagos)
- `Backend/src/InternetCash.Application/Services/TurnAppService.cs` (H7, H8, H9)
- `Backend/src/InternetCash.Application/Services/ReportingAppServices.cs` (H10)
- `Backend/src/InternetCash.Infrastructure/Persistence/Configurations.cs` + migración `20261204034955_MethodPaymentUniqueDescription` + snapshot (H5)
- Pruebas: `Backend/tests/InternetCash.Tests/EndpointAuditRegressionTests.cs` (6 nuevas), `TestSupport.cs` (doble InMemory de `LockUserAsync`)
- `Postman/InternetCash.postman_collection.json` (folder 15, solo adiciones)

No se cambiaron la arquitectura (Onion), los contratos de la API (rutas, DTOs), el frontend ni el diseño visual.
Comportamiento visible que cambia: las respuestas de error descritas (500 → 400/409, 200 → 400/404) y la serialización
de inicios de sesión simultáneos del **mismo** usuario (usuarios distintos no se bloquean entre sí).

---

## 6. Observaciones no corregidas (diseño, recomendaciones o fuera de alcance)

| # | Observación | Motivo por el que no se cambió |
|---|---|---|
| O1 | La API serializa las fechas UTC **sin designador "Z"** (`2026-12-04T03:46:50.11373`). | Ya compensado en el frontend (`UtcDatesInterceptor`); cambiarlo altera el contrato. Fue la causa del único falso positivo del script "antes". |
| O2 | El login responde **403 con el estado** (bloqueado, pendiente, inactivo) a un usuario existente y **401** a uno inexistente: permite enumerar usuarios. | ✅ **Corregida en la fase 2** (sección 12). |
| O3 | Contratos, pagos y atenciones (`GET`) son legibles por **cualquier rol autenticado**, incluido el gestor, y contienen nombre e identificación del cliente, mientras `/api/clients` se limita a cajero/admin. | ✅ **Corregida en la fase 2** (sección 12). |
| O4 | No hay limitación de tasa (rate limiting) por IP; la protección es el bloqueo por usuario (ahora consistente, H2). | Mejora de infraestructura, fuera del alcance de "corregir sin cambiar arquitectura". |
| O5 | La recuperación de contraseña desbloquea a un usuario `BLO` (verificado). | Comportamiento documentado en el README. |
| O6 | XSS: la API guarda y devuelve el texto literal en JSON (`application/json`), verificado con `<script>` e `<img onerror>`. La protección depende del escape de Angular al renderizar. | ✅ **Verificada en Chrome en la integración final**: el payload se muestra como texto y no se ejecuta (sección 12). |
| O7 | `PUT /api/cashes/{id}` con `active=false` solo verifica que no haya sesión abierta; no verifica turnos pendientes (el `DELETE` sí). | ✅ **Corregida en la integración final** (sección 12). |
| O8 | Aprobaciones simultáneas del mismo usuario devuelven 4 × 200 (idempotente, estado final ACT consistente). | Sin impacto en datos. |
| O9 | El README indica 65 pruebas xUnit y 141 peticiones Postman. | ✅ README y PLAN actualizados con las cifras definitivas en la integración final. |

---

## 7. Reglas de negocio verificadas

| Regla | Escenarios ejecutados (resultado) |
|---|---|
| Máximo dos cajeros por caja | 3er cajero → 409; mismo cajero dos veces → 409; **5 asignaciones simultáneas → exactamente 2 éxitos y 3 × 409**; invariante en BD (ninguna caja con >2) ✅ |
| Imposibilidad de operar simultáneamente una caja | 2º cajero abre caja ocupada → 409; abrir una segunda caja → 409; operar sin caja (llamar, cola, contratar, pagar, atender, anular) → 409; **8 aperturas simultáneas de 2 cajeros → un único dueño**; 5 llamadas simultáneas → 1 turno EAT; logout concurrente con 15 operaciones → 0 operaciones posteriores al cierre (suite de concurrencia) ✅; gestor ya no anula turnos EAT (H9) ✅ |
| Aprobación de usuarios creados por gestores | Gestor crea cajero/gestor → PEN; PEN no inicia sesión (403) ni recibe correo de recuperación; gestor no aprueba (403); admin aprueba → ACT con `userApproval`/`dateApproval`; rechazo → INA + eliminación lógica; gestor solo ve sus pendientes; bienvenida del gestor lista sus pendientes; carga masiva del gestor → PEN ✅ |
| Identificación única de clientes | Duplicado → 400; **duplicado de un cliente eliminado lógicamente → 400** (solo una vez); 8 registros simultáneos → 1 creado; duplicados dentro de la carga masiva y contra BD reportados por fila; 10/13 dígitos OK, 9/14, letras, guion y espacios → 400 ✅ |
| Códigos de turno correctos y únicos | Formato `XX0000` con prefijo del tipo (AC, PS, CS, CC, CF, CA); secuencia +1; **20 turnos simultáneos → 20 códigos únicos y consecutivos**; CHECK y unicidad por día en BD; tipo eliminado/inexistente → 404 ✅ |
| Cambio de servicio con la misma fecha fin | Original → SUS; nuevo → REN con `previousContractId`, mismo cliente y forma de pago y **`enddate` idéntico en BD**; mismo servicio o misma velocidad → 400; sobre SUS/CAN → 400; **3 cambios simultáneos → 1 éxito y un solo REN**; atención CC registrada ✅ |
| Cancelación de contratos | Estado CAN y fecha fin = momento de la cancelación; atención CA (motivo recortado ≤ 500); cancelar de nuevo, pagar, cambiar servicio o forma de pago sobre CAN → 400; **cancelación vs. cambio de servicio simultáneos → gana exactamente una con estado coherente** ✅ |
| Cambio de forma de pago | Actualiza solo la forma de pago (estado y fechas intactos); misma forma → 400; inexistente → 404; sobre SUS/CAN → 400; otro cajero → 409; atención CF ✅ |
| Registro correcto de pagos | Monto por defecto = precio del servicio y forma de pago del contrato; redondeo a 2 decimales; 0, negativo, 0.001 (H4), > DECIMAL(10,2), no numérico → 400; contrato no vigente → 400; **5 pagos simultáneos → 5 registrados**; anulación lógica excluida de listados y del dashboard (H10) ✅ |
| Recuperación de contraseña de un solo uso | Token de 64 hex por correo (Mailpit), solo su hash SHA-256 en BD; reutilización → 400; token anterior invalidado por una nueva solicitud → 400; expirado → 400; correo desconocido → 200 sin correo (sin enumeración); revoca sesiones previas; **10 resets simultáneos → 1 éxito** (suite de concurrencia) ✅ |
| Revocación de sesiones | JWT revocado por logout, nuevo login, cambio de rol, cambio de contraseña, desactivación, bloqueo, eliminación y restablecimiento → 401; sigue revocado tras reiniciar la API; logins simultáneos → 1 sesión (H3) ✅ |
| Menú dinámico según el rol | `GET /api/menu` = filas de `rolmenu`/`menu` en BD, en el mismo orden, para los 3 roles; Dashboard solo para admin; caja y clientes solo para cajero; **desactivar una opción en BD la retira del menú sin redespliegue** ✅ |

---

## 8. Requisitos del PDF

| Requisito (PDF) | Estado | Evidencia |
|---|---|---|
| Admin crea gestores y cajeros | ✅ Cumplido | Bloque 05 (ACT y aprobado automáticamente) |
| Gestor crea cajeros/gestores con aprobación del admin | ✅ Cumplido | Bloque 05 y sección 7 |
| Username 8–20, letras + al menos un número, sin especiales, no duplicado | ✅ Cumplido | 7/8/20/21 caracteres, solo letras, solo números, `_`, espacio, `ñ`, duplicado (también con otra capitalización y de usuario eliminado) |
| Contraseña ≥1 número, ≥1 mayúscula, 8–30 | ✅ Cumplido | 7/8/30/31 caracteres, sin número, sin mayúscula; almacenada con BCrypt |
| Cliente: identificación 10–13 solo dígitos; dirección y referencia 20–100; teléfono ≥10 dígitos, solo números, inicia con 09 | ✅ Cumplido | Límites exactos y ±1 (incluye espacios alrededor) |
| Cliente se registra una sola vez (por identificación) y se busca por identificación | ✅ Cumplido | Sección 7; `by-identification` 200/404/400 |
| Turno: 6 caracteres = 2 mayúsculas + 4 números según tipo de atención | ✅ Cumplido | Sección 7 |
| Contrato: cambio de servicio (VIG/REN→SUS, nuevo REN, misma fecha fin), cancelación (estado + fecha fin), cambio de forma de pago | ✅ Cumplido | Sección 7 |
| Máx. 2 usuarios por caja y sin uso simultáneo | ✅ Cumplido | Sección 7 |
| CRUD de cada tabla, eliminaciones lógicas | ✅ Cumplido | Altas/lecturas/modificaciones/bajas por recurso; `isdeleted = 1` verificado en BD para usuarios, clientes, cajas, turnos, servicios, equipos, formas de pago, contratos y pagos; tipos de atención y atenciones verificados por 404 posterior (excepciones de CRUD justificadas en el README) |
| Swagger, Entity Framework, al menos 1 SP/función, Onion | ✅ Cumplido | `swagger.json` (85 operaciones); 4 SP + `fn_turns_attended` existen y se ejecutan; capas Domain/Application/Infrastructure/Api |
| Bienvenida: turnos atendidos hoy (cajero propios, gestor asignados por él, admin total) y pendientes del gestor | ✅ Cumplido (API) | `GET /api/home/summary` comparado con conteos en BD (zona America/Guayaquil) |
| Dashboard admin: indicadores de usuarios y de cajas/cajeros/gestores con filtro de fechas | ✅ Cumplido (API), tras corregir H10 | Bloque 14 comparado con BD |
| Carga masiva de usuarios y clientes (.xlsx / .csv) | ✅ Cumplido (API) | CSV con `,` y `;`, cabeceras en español, XLSX, filas inválidas reportadas, archivo vacío/corrupto/otra extensión/sin archivo → 400, > 5 MB → 400 |
| Menú desde BD según rol | ✅ Cumplido (API) | Sección 7 |
| Login con recuperación de contraseña | ✅ Cumplido (API) | Bloque 04 |
| Dockerizar backend y frontend con comunicación | ✅ Backend verificado | API + SQL Server + Mailpit levantados con `docker compose`; el servicio `web` no se levantó en esta auditoría |
| Script de SP/funciones; Postman con CRUD + registro de usuarios + login | ✅ Cumplido | `Backend/Database/StoredProcedures.sql`; colección 85/85 endpoints |
| Interfaces Angular (login con validación previa, bienvenida, dashboard, módulos por rol, rutas modulares y protegidas, interceptor, mensajes, loading, plantilla) | ⚠️ **No verificado en esta auditoría** | Fuera del alcance (endpoints). Solo se ejecutaron las 14 pruebas unitarias de vitest (OK). Las afirmaciones de E2E del README no se re-ejecutaron. |

No queda ningún requisito de backend pendiente según las pruebas ejecutadas. Los requisitos de interfaz quedan
**sin verificar** (no pendientes ni fallidos): requieren un recorrido E2E en navegador que no formó parte de esta auditoría.

---

## 9. Cobertura real

<!-- GEN:CATEGORIAS:INICIO -->
| Bloque de la batería | Verificaciones | OK |
|---|---:|---:|
| 01 Matriz de autenticación y roles | 329 | 329 |
| 02 JWT | 18 | 18 |
| 03 Login y estados de usuario | 47 | 47 |
| 04 Recuperación de contraseña | 25 | 25 |
| 05 Usuarios | 120 | 120 |
| 06 Catálogos | 46 | 46 |
| 07 Servicios y equipos | 43 | 43 |
| 08 Cajas | 52 | 52 |
| 09 Turnos | 50 | 50 |
| 10 Operación de turnos | 15 | 15 |
| 11 Clientes | 70 | 70 |
| 12 Contratos, pagos y atenciones | 113 | 113 |
| 13 Exclusividad de caja | 6 | 6 |
| 14 Menú, bienvenida y dashboard | 39 | 39 |
| 15 Integridad de datos (SQL Server) | 18 | 18 |
| 16 Persistencia tras reinicio de la API | 6 | 6 |
| 17 Errores no controlados | 1 | 1 |
<!-- GEN:CATEGORIAS:FIN -->

Cobertura por tipo de escenario solicitado (cada fila se aplica a todos los endpoints donde el escenario tiene sentido):

| Escenario | Cobertura |
|---|---|
| Sin autenticación | 82/82 endpoints protegidos (los 3 públicos se prueban con cuerpo vacío) |
| Permisos por rol | 3 roles × 81 endpoints en la matriz + `logout` en su bloque |
| JWT expirado, inválido, manipulado, revocado | 18 escenarios (bloque 02) + revocaciones en los bloques 03, 04 y 05 |
| Usuarios bloqueados, pendientes, desactivados, eliminados | Login, token vigente, asignación a caja, recuperación de contraseña |
| Campos vacíos, nulos, longitudes, formatos, tipos, JSON mal formado | Todos los endpoints con cuerpo |
| Duplicados | Usuarios (username, correo), clientes, servicios, formas de pago, tipos de atención, asignaciones, cargas masivas |
| Ids inexistentes | Todos los endpoints con `{id}` (matriz + bloques funcionales) |
| Eliminación lógica | 11 entidades: 404 posterior (todas), `isdeleted = 1` en BD (9), exclusión de listados y dashboard, reutilización o no de claves |
| Recursos de otros usuarios | Turnos/cajas de otro cajero, pendientes de otro gestor, administrador visto por gestor, operaciones con el turno de otro cajero |
| Inyección SQL / XSS | Login, búsquedas, filtros, rutas, cuerpos (los valores se almacenan literales y la tabla sigue íntegra) |
| Concurrencia | 21 verificaciones de concurrencia en la batería + 14 de `concurrency-check.mjs` |
| Integridad transaccional | Operaciones rechazadas sin registros parciales, operación + atención en la misma transacción, carreras SUS/REN/CAN, 18 invariantes en BD |
| Persistencia | Verificación en SQL Server tras cada escritura relevante y tras reiniciar la API |

---

## 10. Evidencias reproducibles

Archivos (en `audit/evidence/`):

| Archivo | Contenido |
|---|---|
| `swagger.json` | Inventario usado (85 operaciones) |
| `endpoint-audit-before.txt` | Salida completa de la batería sobre el código original (22 fallas) |
| `endpoint-audit-after.txt` | Salida completa de la batería definitiva (998/998, tras el aviso de cuenta bloqueada) |
| `endpoint-audit-results.json` | Cada verificación final: bloque, endpoint, escenario, esperado, obtenido, resultado |
| `dashboard-before.json` | Respuesta del dashboard con registros eliminados incluidos (H10) |
| `newman-baseline-summary.txt`, `newman-after-summary.txt`, `newman-after.txt` | Newman antes (141/191) y después (165/221, salida completa) |
| `concurrency-baseline.txt`, `concurrency-after.txt` | Suite de concurrencia 14/14 antes y después |
| `xunit-baseline.txt`, `xunit-after.txt` | xUnit 65/65 y 71/71 |

Ejecución definitiva: 2026-12-04 04:58:07Z – 04:59:21Z (Newman, concurrencia y batería, en ese orden) sobre la instalación
limpia `icash-final` (creada a las 04:40Z), después del recorrido E2E; xUnit, vitest y build de producción sobre el mismo código
a las 05:00Z. La primera fase de esta auditoría corrió a las 04:07–04:08Z (976/976) y está descrita en las secciones 1–11.

Reproducción completa (entorno aislado, no afecta a desarrollo ni demostración):

```bash
docker compose -p internetcash-audit --env-file audit/audit.env up -d --build sqlserver mailpit api
npx newman run Postman/InternetCash.postman_collection.json --working-dir Postman \
    --env-var baseUrl=http://localhost:5200 --env-var mailpitUrl=http://localhost:8027
API=http://localhost:5200 MAILPIT=http://localhost:8027 SQL_CONTAINER=internetcash-audit-sqlserver-1 \
    node Backend/tests/concurrency/concurrency-check.mjs
node audit/endpoint-audit.mjs            # usa :5200 / :8027 / internetcash-audit-* por defecto
node audit/build-report.mjs              # regenera las tablas de este informe desde la evidencia
./dn.sh dotnet test InternetCash.sln
docker compose -p internetcash-audit down -v   # descarta el entorno y su base de datos
```

Las verificaciones globales de integridad (bloque 15) recorren **toda** la base de auditoría: deben ejecutarse sobre una
base nueva o que solo contenga datos generados con el código corregido.

---

## 11. Limitaciones

- **Interferencia externa:** otra sesión activa en este proyecto recreó (`kill/destroy/rename/start`) y reinició el
  contenedor `internetcash-audit-api-1` durante dos corridas, que se abortaron con "socket closed" (no por fallos de la
  API: 0 reinicios por error, sin OOM ni excepciones en el log). La evidencia final proviene del entorno privado
  `icash-auditfinal`, cuyo único reinicio es el de la prueba de persistencia del bloque 16.
- **Concurrencia real solo contra SQL Server:** las pruebas xUnit usan EF InMemory, que no tiene bloqueos de fila ni
  índices únicos; H2, H3, H5 y H6 se verifican únicamente con la batería contra SQL Server. Las 6 pruebas xUnit nuevas
  se ejecutaron después de las correcciones (no se ejecutaron contra el código original).
- La concurrencia probada es de 5 a 20 peticiones simultáneas desde una sola máquina; no es una prueba de carga.
- Los JWT expirados/manipulados se firman con la clave pública de desarrollo; en otro entorno la clave es distinta.
- La carga > 5 MB se mide con `curl` (el `fetch` de Node aborta la escritura cuando el servidor responde antes de leer
  todo el cuerpo); el servidor respondió 400.
- Correo verificado solo contra Mailpit (SMTP de pruebas).
- Frontend: no se auditó la UI (ver sección 8); el servicio `web` no se levantó.
- Los conteos de "turnos atendidos hoy" se comparan usando la zona `America/Guayaquil` (UTC−5, sin horario de verano),
  la misma que usa la API.

---

## 12. Fases posteriores: revisión de seguridad e integración final

**Fase 2** (detalle en `audit/FASE2_REVISION.md`):

- **O2, enumeración de usuarios en el login.** Antes había tres canales: código, mensaje y tiempo (4 ms si el usuario
  no existía frente a 187 ms si existía). Ahora, sin la contraseña correcta, la respuesta es idéntica (401, mismo mensaje,
  unos 111–118 ms con una verificación BCrypt de relleno). Evidencia: `audit/evidence/phase2-enumeration-before.txt` y
  `-after.txt`. **Actualización 11/12 (decisión del usuario):** desde el tercer fallo la cuenta bloqueada se informa con
  «Cuenta bloqueada. Por favor, contacte con el administrador.» (403), igual acierte o no la contraseña; el resto de casos mantiene la respuesta genérica.
- **O3, mínimo privilegio.** Los `GET` de contratos, pagos y atenciones quedan para Cajero y Administrador (gestor → 403).
  El PDF no asigna al gestor datos de clientes y el frontend solo los consume desde el módulo del cajero.

**Integración final:**

- **O7.** Desactivar una caja con turnos `PEN`/`EAT` → 400 con el mensaje «No se puede desactivar la caja: tiene
  turnos pendientes o en atención. Reasígnelos a otra caja o anúlelos primero.». Se verificó que la reasignación de
  turnos sigue funcionando y que, sin turnos pendientes, la caja se desactiva (xUnit, batería y Postman).
- **O6.** En Chrome, un cliente con `<img src=x onerror=…>` y `<script>` en el nombre se muestra como texto literal:
  `window.__xss` queda indefinido y no se inserta ningún `<img>` (`audit/e2e`, paso XSS).
- **Batería.** Matriz de roles actualizada, verificaciones de no enumeración, de cuenta bloqueada y de O7: **998/998**.
- **Postman.** Folder 15 con 36 peticiones: 177 peticiones y 236 aserciones.
- **xUnit.** 75 pruebas: 1 actualizada (el tercer fallo devuelve 401) y 4 nuevas (2 de login y 2 de O7).

Las tablas de las secciones 3 y 9 y el anexo A reflejan la ejecución definitiva.

## Anexo A. Detalle de escenarios por endpoint (esperado vs. obtenido)

Generado desde `audit/evidence/endpoint-audit-results.json` (ejecución final).

<!-- GEN:DETALLE:INICIO -->
#### GET `/api/attentions`

Roles: Admin, Cajero · 6 escenarios · 6 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Listar por turno → 200 | 200 | 200 | ✅ |
| Atenciones del turno = BD (CS, CC, CF, PS y AC) <br><sub>12</sub> | OK | OK | ✅ |

#### POST `/api/attentions`

Roles: Cajero · 12 escenarios · 12 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Atención general → 201 | 201 | 201 | ✅ |
| Detalle vacío → 400 | 400 | 400 | ✅ |
| Detalle nulo → 400 | 400 | 400 | ✅ |
| Detalle de 501 caracteres → 400 | 400 | 400 | ✅ |
| Detalle de 500 caracteres (máximo) → 201 | 201 | 201 | ✅ |
| Cliente inexistente → 404 | 404 | 404 | ✅ |
| Turno no en atención → 400 | 400 | 400 | ✅ |
| Otro cajero → 409 | 409 | 409 | ✅ |

#### GET `/api/attentions/{id}`

Roles: Admin, Cajero · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Obtener → 200 | 200 | 200 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Atención eliminada → 404 | 404 | 404 | ✅ |

#### DELETE `/api/attentions/{id}`

Roles: Admin · 6 escenarios · 6 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Admin elimina atención (lógico) → 204 | 204 | 204 | ✅ |
| Eliminar de nuevo → 404 | 404 | 404 | ✅ |

#### GET `/api/attention-types`

Roles: Admin, Gestor, Cajero (autenticado) · 5 escenarios · 5 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Listar → 200 | 200 | 200 | ✅ |

#### POST `/api/attention-types`

Roles: Admin · 12 escenarios · 12 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Crear con código en minúsculas (se normaliza) → 201 | 201 | 201 | ✅ |
| Código normalizado a mayúsculas | OK | OK | ✅ |
| Código duplicado → 400 | 400 | 400 | ✅ |
| Código de 3 letras → 400 | 400 | 400 | ✅ |
| Código con número → 400 | 400 | 400 | ✅ |
| Código nulo → 400 | 400 | 400 | ✅ |
| Descripción de 101 caracteres → 400 | 400 | 400 | ✅ |
| Recrear código eliminado (reactivación) → 201 | 201 | 201 | ✅ |

#### GET `/api/attention-types/{id}`

Roles: Admin, Gestor, Cajero (autenticado) · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Obtener → 200 | 200 | 200 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Inyección SQL en la ruta (' OR 1=1--) → 404 | 404 | 404 | ✅ |
| Eliminado → 404 | 404 | 404 | ✅ |

#### PUT `/api/attention-types/{id}`

Roles: Admin · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Actualizar descripción → 200 | 200 | 200 | ✅ |
| Descripción vacía → 400 | 400 | 400 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |

#### DELETE `/api/attention-types/{id}`

Roles: Admin · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Tipo del sistema (AC) no se elimina → 400 | 400 | 400 | ✅ |
| Eliminar tipo propio (lógico) → 204 | 204 | 204 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |

#### POST `/api/auth/login`

Roles: Anónimo (público) · 48 escenarios · 48 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Anónimo con cuerpo vacío → validación (no requiere token) | 400 | 400 | ✅ |
| Credenciales válidas (admin) → 200 + token | 200 | 200 | ✅ |
| Respuesta incluye token, expiración y usuario | OK | OK | ✅ |
| Usuario vacío y contraseña vacía | 400 | 400 | ✅ |
| Valores nulos | 400 | 400 | ✅ |
| Cuerpo ausente | 400 | 400 | ✅ |
| JSON mal formado | 400 | 400 | ✅ |
| Tipo de dato incorrecto (username numérico como objeto) | 400 | 400 | ✅ |
| Content-Type no soportado (text/plain) | 415 | 415 | ✅ |
| Usuario inexistente → 401 | 401 | 401 | ✅ |
| Inyección SQL en usuario (' OR '1'='1' --) | 401 | 401 | ✅ |
| Inyección SQL en contraseña de usuario válido | 401 | 401 | ✅ |
| Login por correo electrónico → 200 | 200 | 200 | ✅ |
| Usuario en mayúsculas (collation CI) → 200 | 200 | 200 | ✅ |
| Intento fallido 1 → 401 genérico | 401 | 401 | ✅ |
| Intento fallido 1: mismo mensaje que un usuario inexistente (sin enumeración) <br><sub>Usuario o contraseña incorrectos. Tras 3 intentos fallidos la cuenta se bloquea; si no recuerda su contraseña, use «¿Olvidó su contraseña?».</sub> | OK | OK | ✅ |
| Intento fallido 2 → 401 genérico | 401 | 401 | ✅ |
| Intento fallido 2: mismo mensaje que un usuario inexistente (sin enumeración) <br><sub>Usuario o contraseña incorrectos. Tras 3 intentos fallidos la cuenta se bloquea; si no recuerda su contraseña, use «¿Olvidó su contraseña?».</sub> | OK | OK | ✅ |
| Intento fallido 3 (bloquea la cuenta) → 403 «Cuenta bloqueada…» | 403 | 403 | ✅ |
| Intento fallido 3 (bloquea la cuenta): mensaje «Cuenta bloqueada. Por favor, contacte con el administrador.» <br><sub>Cuenta bloqueada. Por favor, contacte con el administrador.</sub> | OK | OK | ✅ |
| Persistencia: estado BLO y failedattempts=3 en BD | OK | OK | ✅ |
| Usuario bloqueado con contraseña incorrecta → 403 «Cuenta bloqueada…» | 403 | 403 | ✅ |
| Usuario bloqueado con contraseña incorrecta: mensaje «Cuenta bloqueada. Por favor, contacte con el administrador.» <br><sub>Cuenta bloqueada. Por favor, contacte con el administrador.</sub> | OK | OK | ✅ |
| Usuario bloqueado con contraseña CORRECTA (mismo aviso: no revela la contraseña) → 403 «Cuenta bloqueada…» | 403 | 403 | ✅ |
| Usuario bloqueado con contraseña CORRECTA (mismo aviso: no revela la contraseña): mensaje «Cuenta bloqueada. Por favor, contacte con el administrador.» <br><sub>Cuenta bloqueada. Por favor, contacte con el administrador.</sub> | OK | OK | ✅ |
| Usuario bloqueado entrando por correo → 403 «Cuenta bloqueada…» | 403 | 403 | ✅ |
| Usuario bloqueado entrando por correo: mensaje «Cuenta bloqueada. Por favor, contacte con el administrador.» <br><sub>Cuenta bloqueada. Por favor, contacte con el administrador.</sub> | OK | OK | ✅ |
| Intentos sobre una cuenta bloqueada no incrementan el contador | OK | OK | ✅ |
| Tiempo de respuesta: usuario inexistente ≥ 50 % del de un usuario existente (sin canal de tiempo evidente) <br><sub>mediana inexistente=111 ms, existente=115 ms</sub> | OK | OK | ✅ |
| Login correcto tras 2 fallos → 200 | 200 | 200 | ✅ |
| El contador de intentos se reinicia tras login correcto | OK | OK | ✅ |
| Usuario pendiente con contraseña incorrecta → 401 genérico | 401 | 401 | ✅ |
| Usuario pendiente con contraseña incorrecta: mismo mensaje que un usuario inexistente (sin enumeración) <br><sub>Usuario o contraseña incorrectos. Tras 3 intentos fallidos la cuenta se bloquea; si no recuerda su contraseña, use «¿Olvidó su contraseña?».</sub> | OK | OK | ✅ |
| Usuario pendiente con contraseña correcta → 403 (estado solo tras acreditar la contraseña) | 403 | 403 | ✅ |
| Usuario inactivo con contraseña incorrecta → 401 genérico | 401 | 401 | ✅ |
| Usuario inactivo con contraseña incorrecta: mismo mensaje que un usuario inexistente (sin enumeración) <br><sub>Usuario o contraseña incorrectos. Tras 3 intentos fallidos la cuenta se bloquea; si no recuerda su contraseña, use «¿Olvidó su contraseña?».</sub> | OK | OK | ✅ |
| Usuario inactivo con contraseña correcta → 403 | 403 | 403 | ✅ |
| Usuario bloqueado por el administrador intenta entrar → 403 «Cuenta bloqueada…» | 403 | 403 | ✅ |
| Usuario bloqueado por el administrador intenta entrar: mensaje «Cuenta bloqueada. Por favor, contacte con el administrador.» <br><sub>Cuenta bloqueada. Por favor, contacte con el administrador.</sub> | OK | OK | ✅ |
| Usuario eliminado lógicamente con contraseña correcta → 401 genérico | 401 | 401 | ✅ |
| Usuario eliminado lógicamente con contraseña correcta: mismo mensaje que un usuario inexistente (sin enumeración) <br><sub>Usuario o contraseña incorrectos. Tras 3 intentos fallidos la cuenta se bloquea; si no recuerda su contraseña, use «¿Olvidó su contraseña?».</sub> | OK | OK | ✅ |
| Concurrencia: 8 contraseñas incorrectas simultáneas → usuario BLO <br><sub>BD=BLO\|3; respuestas=401,403,401,403,403,403,403,403</sub> | OK | OK | ✅ |
| Concurrencia: se cuentan exactamente 3 fallos (sin actualizaciones perdidas): 2 × 401 genéricos y el resto 403 «Cuenta bloqueada…» <br><sub>BD=BLO\|3; respuestas=401,403,401,403,403,403,403,403</sub> | OK | OK | ✅ |
| Concurrencia: 6 logins correctos simultáneos → una sola sesión activa en BD <br><sub>activas=1; respuestas=200,200,200,200,200,200</sub> | OK | OK | ✅ |
| Contraseña anterior ya no sirve → 401 | 401 | 401 | ✅ |
| Nueva contraseña → 200 | 200 | 200 | ✅ |
| Usuario desbloqueado inicia sesión → 200 | 200 | 200 | ✅ |
| Usuario aprobado puede iniciar sesión → 200 | 200 | 200 | ✅ |

#### POST `/api/auth/logout`

Roles: Admin, Gestor, Cajero (autenticado) · 4 escenarios · 4 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Logout válido → 200 | 200 | 200 | ✅ |
| Logout con token ya revocado → 401 | 401 | 401 | ✅ |
| Persistencia: la sesión queda inactiva en BD con fecha de fin | OK | OK | ✅ |

#### GET `/api/auth/me`

Roles: Admin, Gestor, Cajero (autenticado) · 27 escenarios · 27 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Cabecera Authorization sin esquema Bearer | 401 | 401 | ✅ |
| Token mal formado ("abc.def") | 401 | 401 | ✅ |
| Payload manipulado (rol → ADMINISTRADOR) con firma original | 401 | 401 | ✅ |
| Firmado con otra clave | 401 | 401 | ✅ |
| Algoritmo "none" sin firma | 401 | 401 | ✅ |
| Control: token re-firmado con la clave correcta y vigente → 200 | 200 | 200 | ✅ |
| Token expirado (exp hace 5 min) con sesión activa | 401 | 401 | ✅ |
| Emisor (iss) incorrecto | 401 | 401 | ✅ |
| Audiencia (aud) incorrecta | 401 | 401 | ✅ |
| Session id (sid) inexistente | 401 | 401 | ✅ |
| sid de otro usuario (sub ≠ dueño de la sesión) | 401 | 401 | ✅ |
| Revocado: token anterior tras un nuevo login del mismo usuario | 401 | 401 | ✅ |
| Token del login más reciente sigue válido | 200 | 200 | ✅ |
| Revocado: token tras logout | 401 | 401 | ✅ |
| JWT de usuario desactivado después de emitido → 401 | 401 | 401 | ✅ |
| JWT de usuario bloqueado por el admin → 401 | 401 | 401 | ✅ |
| JWT de usuario eliminado → 401 | 401 | 401 | ✅ |
| Concurrencia: solo un JWT de los logins simultáneos sigue siendo válido <br><sub>válidos=1</sub> | OK | OK | ✅ |
| El restablecimiento revoca las sesiones previas → 401 | 401 | 401 | ✅ |
| Actualizar datos sin rol/contraseña mantiene la sesión → 200 | 200 | 200 | ✅ |
| Cambio de rol revoca el JWT emitido → 401 | 401 | 401 | ✅ |
| Tras reiniciar la API: el JWT sigue válido (sesión persistida en BD) → 200 | 200 | 200 | ✅ |
| Tras reiniciar: un JWT revocado sigue revocado → 401 | 401 | 401 | ✅ |

#### POST `/api/auth/forgot-password`

Roles: Anónimo (público) · 13 escenarios · 13 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Anónimo con cuerpo vacío → validación (no requiere token) | 400 | 400 | ✅ |
| Correo vacío → 400 | 400 | 400 | ✅ |
| Correo nulo → 400 | 400 | 400 | ✅ |
| Formato de correo inválido → 400 | 400 | 400 | ✅ |
| Correo no registrado → 200 (no revela existencia) | 200 | 200 | ✅ |
| Correo no registrado: no se envía correo | OK | OK | ✅ |
| Correo registrado → 200 | 200 | 200 | ✅ |
| Se recibe el correo con token de 64 hex en Mailpit | OK | OK | ✅ |
| Persistencia: solo se guarda el hash SHA-256 del token (no el token en claro) | OK | OK | ✅ |
| Segunda solicitud → 200 (invalida el token anterior) | 200 | 200 | ✅ |
| Se emitió un token distinto | OK | OK | ✅ |
| Usuario pendiente → 200 genérico | 200 | 200 | ✅ |
| Usuario pendiente: no se envía correo | OK | OK | ✅ |

#### POST `/api/auth/reset-password`

Roles: Anónimo (público) · 10 escenarios · 10 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Anónimo con cuerpo vacío → validación (no requiere token) | 400 | 400 | ✅ |
| Token anterior (invalidado por nueva solicitud) → 400 | 400 | 400 | ✅ |
| Token vacío → 400 | 400 | 400 | ✅ |
| Token inexistente → 400 | 400 | 400 | ✅ |
| Contraseña débil (sin mayúscula) → 400 | 400 | 400 | ✅ |
| Contraseña de 31 caracteres → 400 | 400 | 400 | ✅ |
| Token válido → 200 | 200 | 200 | ✅ |
| Reutilizar el mismo token (un solo uso) → 400 | 400 | 400 | ✅ |
| Token expirado (> 30 min) → 400 | 400 | 400 | ✅ |
| Usuario bloqueado restablece su contraseña → 200 | 200 | 200 | ✅ |

#### GET `/api/cashes`

Roles: Admin, Gestor · 5 escenarios · 5 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Listar → 200 | 200 | 200 | ✅ |

#### POST `/api/cashes`

Roles: Admin, Gestor · 10 escenarios · 10 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Gestor crea caja → 201 | 201 | 201 | ✅ |
| Admin crea caja → 201 | 201 | 201 | ✅ |
| Descripción vacía → 400 | 400 | 400 | ✅ |
| Descripción nula → 400 | 400 | 400 | ✅ |
| Descripción de 51 caracteres → 400 | 400 | 400 | ✅ |
| active con tipo incorrecto → 400 | 400 | 400 | ✅ |

#### GET `/api/cashes/{id}`

Roles: Admin, Gestor · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Obtener → 200 | 200 | 200 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Caja eliminada → 404 | 404 | 404 | ✅ |

#### PUT `/api/cashes/{id}`

Roles: Admin, Gestor · 12 escenarios · 12 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Actualizar → 200 | 200 | 200 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Descripción vacía → 400 | 400 | 400 | ✅ |
| Desactivar caja en uso → 400 | 400 | 400 | ✅ |
| Desactivar caja con turnos pendientes → 400 (O7) | 400 | 400 | ✅ |
| O7: mensaje comprensible que indica reasignar o anular los turnos <br><sub>No se puede desactivar la caja: tiene turnos pendientes o en atención. Reasígnelos a otra caja o anúlelos primero.</sub> | OK | OK | ✅ |
| Renombrar (sigue activa) una caja con turnos pendientes → 200 | 200 | 200 | ✅ |
| O7: sin turnos pendientes la caja se desactiva → 200 | 200 | 200 | ✅ |

#### DELETE `/api/cashes/{id}`

Roles: Admin, Gestor · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Eliminar caja en uso → 400 | 400 | 400 | ✅ |
| Eliminar caja sin uso (lógico) → 204 | 204 | 204 | ✅ |
| Persistencia: isdeleted=1 y asignaciones liberadas | OK | OK | ✅ |
| Eliminar inexistente → 404 | 404 | 404 | ✅ |

#### POST `/api/cashes/{id}/users`

Roles: Admin, Gestor · 18 escenarios · 18 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Asignar cajero 1 → 200 | 200 | 200 | ✅ |
| Asignar el mismo cajero otra vez → 409 | 409 | 409 | ✅ |
| Asignar cajero 2 → 200 | 200 | 200 | ✅ |
| Asignar un 3er cajero → 409 (máximo 2 por caja) | 409 | 409 | ✅ |
| Persistencia: la caja tiene exactamente 2 cajeros | OK | OK | ✅ |
| Asignar un gestor (no cajero) → 400 | 400 | 400 | ✅ |
| Asignar cajero inactivo → 400 | 400 | 400 | ✅ |
| Asignar cajero pendiente de aprobación → 400 | 400 | 400 | ✅ |
| Usuario inexistente → 404 | 404 | 404 | ✅ |
| Caja inexistente → 404 | 404 | 404 | ✅ |
| userId nulo → 400/404 | 400\|404 | 400 | ✅ |
| Caja inactiva → 400 | 400 | 400 | ✅ |
| Concurrencia: 5 asignaciones simultáneas → exactamente 2 éxitos y 3 × 409 <br><sub>409,409,200,200,409</sub> | OK | OK | ✅ |
| Concurrencia: BD con 2 asignaciones | OK | OK | ✅ |

#### DELETE `/api/cashes/{id}/users/{userId}`

Roles: Admin, Gestor · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Desasignar cajero → 200 | 200 | 200 | ✅ |
| Desasignar cajero no asignado → 404 | 404 | 404 | ✅ |
| Desasignar cajero que está operando → 400 | 400 | 400 | ✅ |

#### GET `/api/cashes/mine`

Roles: Cajero · 6 escenarios · 6 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Cajero ve sus cajas → 200 | 200 | 200 | ✅ |
| Solo cajas asignadas al cajero (recurso propio) | OK | OK | ✅ |

#### GET `/api/cashes/session`

Roles: Cajero · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 204 | ✅ |
| Sin caja abierta → 204 | 204 | 204 | ✅ |
| Con caja abierta → 200 | 200 | 200 | ✅ |
| Tras reiniciar la API: la sesión de caja persiste → 200 | 200 | 200 | ✅ |

#### POST `/api/cashes/{id}/open`

Roles: Cajero · 16 escenarios · 16 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Abrir caja no asignada → 400 | 400 | 400 | ✅ |
| Abrir caja inexistente → 400 | 400\|404 | 400 | ✅ |
| Abrir caja inactiva → 400 | 400 | 400 | ✅ |
| Cajero 1 abre caja A → 200 | 200 | 200 | ✅ |
| Reabrir la misma caja (mismo cajero) → 200 (reutiliza la sesión) | 200 | 200 | ✅ |
| Cajero 2 abre caja A ocupada → 409 (uso exclusivo) | 409 | 409 | ✅ |
| Cajero 3 abre caja X (asignado) → 200 | 200 | 200 | ✅ |
| Cajero 3 abre otra caja teniendo una abierta → 409 | 409 | 409 | ✅ |
| Persistencia: una sola sesión abierta por caja y por cajero | OK | OK | ✅ |
| Abrir caja eliminada → 400 | 400\|404 | 400 | ✅ |
| Concurrencia: 8 aperturas simultáneas de 2 cajeros → un único dueño; el otro recibe 409 <br><sub>dueños=18; 409,200,409,200,409,200,409,200</sub> | OK | OK | ✅ |
| BD: una sola sesión abierta para la caja | OK | OK | ✅ |

#### POST `/api/cashes/{id}/close`

Roles: Cajero · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Cajero 2 cierra caja que no tiene abierta → 404 | 404 | 404 | ✅ |
| Cajero 3 cierra su caja → 204 | 204 | 204 | ✅ |
| Cerrar de nuevo → 404 | 404 | 404 | ✅ |
| Cerrar caja con turno en atención → 400 | 400 | 400 | ✅ |

#### GET `/api/catalogs/roles`

Roles: Admin, Gestor, Cajero (autenticado) · 6 escenarios · 6 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Listar roles → 200 | 200 | 200 | ✅ |
| Roles: ADMINISTRADOR, GESTOR, CAJERO | OK | OK | ✅ |

#### GET `/api/catalogs/user-statuses`

Roles: Admin, Gestor, Cajero (autenticado) · 6 escenarios · 6 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Estados de usuario → 200 | 200 | 200 | ✅ |
| Estados ACT, INA, BLO, PEN | OK | OK | ✅ |

#### GET `/api/catalogs/attention-statuses`

Roles: Admin, Gestor, Cajero (autenticado) · 6 escenarios · 6 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Estados de atención → 200 | 200 | 200 | ✅ |
| Estados PEN, EAT, ATE, ANU | OK | OK | ✅ |

#### GET `/api/catalogs/contract-statuses`

Roles: Admin, Gestor, Cajero (autenticado) · 6 escenarios · 6 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Estados de contrato → 200 | 200 | 200 | ✅ |
| Estados VIG, REN, SUS, CAN | OK | OK | ✅ |

#### GET `/api/clients`

Roles: Admin, Cajero · 9 escenarios · 9 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Cajero lista clientes → 200 | 200 | 200 | ✅ |
| Admin lista clientes → 200 | 200 | 200 | ✅ |
| Inyección SQL en search → 200 sin resultados | 200 | 200 | ✅ |
| search con inyección no devuelve registros | OK | OK | ✅ |
| Filtro active inválido → 400 | 400 | 400 | ✅ |

#### POST `/api/clients`

Roles: Cajero · 43 escenarios · 43 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Crear cliente válido → 201 | 201 | 201 | ✅ |
| Cliente con nombres, apellidos, identificación, correo, teléfono, dirección y referencia | OK | OK | ✅ |
| Identificación duplicada (registro único) → 400 | 400 | 400 | ✅ |
| Cuerpo vacío → 400 | 400 | 400 | ✅ |
| Campos nulos → 400 | 400 | 400 | ✅ |
| Identificación de 9 dígitos → 400 | 400 | 400 | ✅ |
| Identificación de 10 dígitos (mínimo) → 201 | 201 | 201 | ✅ |
| Identificación de 13 dígitos (máximo) → 201 | 201 | 201 | ✅ |
| Identificación de 14 dígitos → 400 | 400 | 400 | ✅ |
| Identificación con letras → 400 | 400 | 400 | ✅ |
| Identificación con guion → 400 | 400 | 400 | ✅ |
| Identificación con espacios internos → 400 | 400 | 400 | ✅ |
| Teléfono que no inicia con 09 → 400 | 400 | 400 | ✅ |
| Teléfono de 9 dígitos → 400 | 400 | 400 | ✅ |
| Teléfono de 10 dígitos (mínimo) → 201 | 201 | 201 | ✅ |
| Teléfono de 13 dígitos (máximo de columna) → 201 | 201 | 201 | ✅ |
| Teléfono de 14 dígitos → 400 | 400 | 400 | ✅ |
| Teléfono con letras → 400 | 400 | 400 | ✅ |
| Teléfono con prefijo +593 → 400 | 400 | 400 | ✅ |
| Dirección de 19 caracteres → 400 | 400 | 400 | ✅ |
| Dirección de 20 caracteres (mínimo) → 201 | 201 | 201 | ✅ |
| Dirección de 100 caracteres (máximo) → 201 | 201 | 201 | ✅ |
| Dirección de 101 caracteres → 400 | 400 | 400 | ✅ |
| Dirección de 19 caracteres con espacios alrededor → 400 | 400 | 400 | ✅ |
| Referencia de 19 caracteres → 400 | 400 | 400 | ✅ |
| Referencia de 101 caracteres → 400 | 400 | 400 | ✅ |
| Referencia de 20 caracteres (mínimo) → 201 | 201 | 201 | ✅ |
| Correo inválido → 400 | 400 | 400 | ✅ |
| Correo de 121 caracteres → 400 | 400 | 400 | ✅ |
| Nombre vacío → 400 | 400 | 400 | ✅ |
| Nombre de 51 caracteres → 400 | 400 | 400 | ✅ |
| Apellido de 51 caracteres → 400 | 400 | 400 | ✅ |
| Nombre con inyección SQL se guarda como texto → 201 | 201 | 201 | ✅ |
| Inyección SQL: la tabla client sigue existiendo y el valor se guardó literal | OK | OK | ✅ |
| Nombre con XSS (<img onerror>) se guarda como texto → 201 | 201 | 201 | ✅ |
| XSS: respuesta JSON con el valor literal (el frontend escapa al renderizar) | OK | OK | ✅ |
| Re-registrar identificación de cliente eliminado → 400 (registro único) | 400 | 400 | ✅ |
| Concurrencia: 8 registros simultáneos con la misma identificación → 1 creado, resto 400/409, sin 5xx <br><sub>409,201,409,409,409,409,409,409</sub> | OK | OK | ✅ |
| Concurrencia: un solo cliente en BD | OK | OK | ✅ |

#### GET `/api/clients/{id}`

Roles: Admin, Cajero · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Obtener → 200 | 200 | 200 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Eliminado → 404 | 404 | 404 | ✅ |
| Tras reiniciar la API: el cliente sigue existiendo → 200 | 200 | 200 | ✅ |

#### PUT `/api/clients/{id}`

Roles: Cajero · 9 escenarios · 9 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Actualizar → 200 | 200 | 200 | ✅ |
| Persistencia: apellido actualizado en BD | OK | OK | ✅ |
| Cambiar identificación a una existente → 400 | 400 | 400 | ✅ |
| Datos inválidos → 400 | 400 | 400 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |

#### DELETE `/api/clients/{id}`

Roles: Cajero · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Eliminar (lógico) → 204 | 204 | 204 | ✅ |
| Persistencia: isdeleted=1 | OK | OK | ✅ |
| Eliminar de nuevo → 404 | 404 | 404 | ✅ |
| Cliente con contrato vigente no se elimina → 400 | 400 | 400 | ✅ |

#### GET `/api/clients/by-identification/{identification}`

Roles: Cajero · 9 escenarios · 9 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Buscar por identificación existente → 200 | 200 | 200 | ✅ |
| Identificación no registrada → 404 | 404 | 404 | ✅ |
| Identificación con letras → 400 | 400 | 400 | ✅ |
| Identificación corta → 400 | 400 | 400 | ✅ |
| Inyección SQL en la ruta (1' OR '1'='1) → 400 | 400 | 400 | ✅ |

#### PATCH `/api/clients/{id}/status`

Roles: Cajero · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Desactivar → 200 | 200 | 200 | ✅ |
| Activar → 200 | 200 | 200 | ✅ |
| Valor no booleano → 400 | 400 | 400 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |

#### POST `/api/clients/bulk`

Roles: Cajero · 10 escenarios · 10 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| CSV (;) con encabezados en español, válidos e inválidos → 200 | 200 | 200 | ✅ |
| Resultado: 5 filas, 2 creadas, 3 errores (formato, duplicado en archivo, ya registrado) <br><sub>{"totalRows":5,"created":2,"errors":[{"row":4,"message":"La identificación debe contener solo números, entre 10 y 13 dígitos. El correo no tiene un formato váli</sub> | OK | OK | ✅ |
| Archivo XLSX → 200 | 200 | 200 | ✅ |
| Archivo vacío → 400 | 400 | 400 | ✅ |
| Extensión no soportada (.json) → 400 | 400 | 400 | ✅ |
| Sin archivo → 400 | 400 | 400 | ✅ |

#### GET `/api/contracts`

Roles: Admin, Cajero · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Listar por cliente → 200 | 200 | 200 | ✅ |
| Filtro por cliente | OK | OK | ✅ |
| Filtro clientId inválido → 400 | 400 | 400 | ✅ |

#### POST `/api/contracts`

Roles: Cajero · 20 escenarios · 20 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Forma de pago inexistente → 404 | 404 | 404 | ✅ |
| Servicio inexistente → 404 | 404 | 404 | ✅ |
| Servicio inactivo → 400 | 400 | 400 | ✅ |
| Cliente inexistente → 404 | 404 | 404 | ✅ |
| Cliente inactivo → 400 | 400 | 400 | ✅ |
| Plazo 0 meses → 400 | 400 | 400 | ✅ |
| Plazo 61 meses → 400 | 400 | 400 | ✅ |
| Turno no en atención por el cajero → 400 | 400 | 400 | ✅ |
| Turno inexistente → 404 | 404 | 404 | ✅ |
| Otro cajero (sin la caja) usa el turno → 409 | 409 | 409 | ✅ |
| Cuerpo vacío → 404/400 | 400\|404 | 404 | ✅ |
| Integridad transaccional: operaciones rechazadas no dejan contratos ni atenciones <br><sub>3\|19 → 3\|19</sub> | OK | OK | ✅ |
| Contratar servicio → 201 (VIG) | 201 | 201 | ✅ |
| Contrato VIG con fecha fin = inicio + 12 meses | OK | OK | ✅ |
| Atención CS registrada en la misma transacción | OK | OK | ✅ |
| Operar con turno ya finalizado → 400 | 400 | 400 | ✅ |

#### GET `/api/contracts/{id}`

Roles: Admin, Cajero · 9 escenarios · 9 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Obtener → 200 | 200 | 200 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Contrato eliminado → 404 | 404 | 404 | ✅ |
| Tras reiniciar la API: contrato cancelado persiste → 200 | 200 | 200 | ✅ |
| Tras reiniciar: estado CAN intacto | OK | OK | ✅ |

#### DELETE `/api/contracts/{id}`

Roles: Admin · 9 escenarios · 9 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Contrato con pagos no se elimina → 400 | 400 | 400 | ✅ |
| Gestor intenta eliminar → 403 | 403 | 403 | ✅ |
| Admin elimina contrato sin pagos (lógico) → 204 | 204 | 204 | ✅ |
| Persistencia: isdeleted=1 | OK | OK | ✅ |
| Eliminar inexistente → 404 | 404 | 404 | ✅ |

#### POST `/api/contracts/{id}/change-service`

Roles: Cajero · 19 escenarios · 19 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Mismo servicio → 400 | 400 | 400 | ✅ |
| Servicio de igual velocidad → 400 | 400 | 400 | ✅ |
| Servicio inactivo → 400 | 400 | 400 | ✅ |
| Servicio inexistente → 404 | 404 | 404 | ✅ |
| Contrato inexistente → 404 | 404 | 404 | ✅ |
| Sin turno en atención → 400 | 400 | 400 | ✅ |
| Concurrencia: 3 cambios simultáneos del mismo contrato → 1 éxito, resto 400/409, sin 5xx <br><sub>400,200,400</sub> | OK | OK | ✅ |
| Concurrencia: un solo contrato REN derivado | OK | OK | ✅ |
| Contrato original queda SUS | OK | OK | ✅ |
| Nuevo contrato REN, mismo cliente y forma de pago, servicio nuevo, previousContractId | OK | OK | ✅ |
| La fecha fin del contrato se mantiene <br><sub>2027-12-11T18:38:03.3677764 vs 2027-12-11T18:38:03.3677764</sub> | OK | OK | ✅ |
| Persistencia BD: enddate idéntico entre SUS y REN | OK | OK | ✅ |
| Atención CC registrada | OK | OK | ✅ |
| Cambiar un contrato SUS → 400 | 400 | 400 | ✅ |
| Cambio de servicio sobre contrato cancelado → 400 | 400 | 400 | ✅ |

#### POST `/api/contracts/{id}/change-payment-method`

Roles: Cajero · 13 escenarios · 13 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Misma forma de pago → 400 | 400 | 400 | ✅ |
| Forma de pago inexistente → 404 | 404 | 404 | ✅ |
| Contrato SUS → 400 | 400 | 400 | ✅ |
| Contrato inexistente → 404 | 404 | 404 | ✅ |
| Otro cajero → 409 | 409 | 409 | ✅ |
| Cambiar forma de pago (contrato REN) → 200 | 200 | 200 | ✅ |
| Forma de pago actualizada; estado y fechas intactos | OK | OK | ✅ |
| Atención CF registrada | OK | OK | ✅ |
| Cambio de forma de pago sobre contrato cancelado → 400 | 400 | 400 | ✅ |

#### POST `/api/contracts/{id}/cancel`

Roles: Cajero · 11 escenarios · 11 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Otro cajero → 409 | 409 | 409 | ✅ |
| Contrato inexistente → 404 | 404 | 404 | ✅ |
| Cancelar contrato (motivo de 1000 caracteres, se recorta) → 200 | 200 | 200 | ✅ |
| Estado CAN y fecha fin actualizada a la fecha de cancelación <br><sub>2026-12-11T18:38:05.0899158</sub> | OK | OK | ✅ |
| Atención CA registrada (detalle ≤ 500) | OK | OK | ✅ |
| Cancelar contrato ya cancelado → 400 | 400 | 400 | ✅ |
| Concurrencia cancelación vs. cambio de servicio: exactamente una gana, sin 5xx y estado coherente <br><sub>400,200 estado=SUS</sub> | OK | OK | ✅ |

#### GET `/api/dashboard/users`

Roles: Admin · 12 escenarios · 12 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Escalada de privilegios con payload manipulado | 401 | 401 | ✅ |
| Indicadores de usuarios → 200 | 200 | 200 | ✅ |
| Bloqueados = BD <br><sub>api=3</sub> | OK | OK | ✅ |
| Pendientes = BD <br><sub>api=4</sub> | OK | OK | ✅ |
| Inactivos = BD <br><sub>api=2</sub> | OK | OK | ✅ |
| Eliminados = BD <br><sub>api=6</sub> | OK | OK | ✅ |
| Total = BD (no eliminados) <br><sub>api=52</sub> | OK | OK | ✅ |
| Sesión activa + sin sesión = activos | OK | OK | ✅ |

#### GET `/api/dashboard/operations`

Roles: Admin · 18 escenarios · 18 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Indicadores de operación con filtro de fechas → 200 | 200 | 200 | ✅ |
| Caja A: turnos creados = BD (sin eliminados) <br><sub>api=28</sub> | OK | OK | ✅ |
| Cajero 1: pagos e importe = BD (excluye anulados) <br><sub>api=6/15.26</sub> | OK | OK | ✅ |
| Cajas eliminadas no aparecen en el dashboard <br><sub>api=16 bd=16</sub> | OK | OK | ✅ |
| Cajeros eliminados no aparecen en el dashboard <br><sub>api=42</sub> | OK | OK | ✅ |
| Importe total de pagos = BD sin anulados <br><sub>api=25.52 bd=25.52</sub> | OK | OK | ✅ |
| Gestor 1: turnos asignados = BD (sin eliminados) | OK | OK | ✅ |
| Gestor 1: usuarios creados = BD (incluye rechazados) <br><sub>api=7</sub> | OK | OK | ✅ |
| Rango futuro sin datos → 200 con ceros | 200 | 200 | ✅ |
| Rango sin datos: todos los contadores de turnos en 0 | OK | OK | ✅ |
| Sin filtros (últimos 30 días) → 200 | 200 | 200 | ✅ |
| Desde > hasta → 400 | 400 | 400 | ✅ |
| Fecha con formato inválido → 400 | 400 | 400 | ✅ |
| Solo "hasta" (2026-12-11) → 200 | 200 | 200 | ✅ |

#### GET `/api/home/summary`

Roles: Admin, Gestor, Cajero (autenticado) · 13 escenarios · 13 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Bienvenida cajero → 200 | 200 | 200 | ✅ |
| Bienvenida gestor → 200 | 200 | 200 | ✅ |
| Bienvenida admin → 200 | 200 | 200 | ✅ |
| Cajero: turnos atendidos hoy por él = BD <br><sub>api=2 bd=2</sub> | OK | OK | ✅ |
| Gestor: turnos asignados por él y atendidos hoy = BD <br><sub>api=2 bd=2</sub> | OK | OK | ✅ |
| Admin: total de turnos atendidos hoy = BD <br><sub>api=4 bd=4</sub> | OK | OK | ✅ |
| Bienvenida incluye los datos del usuario | OK | OK | ✅ |
| Gestor: muestra sus usuarios pendientes de aprobación | OK | OK | ✅ |
| Cajero: no recibe pendientes; recibe sus cajas | OK | OK | ✅ |

#### GET `/api/menu`

Roles: Admin, Gestor, Cajero (autenticado) · 13 escenarios · 13 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Menú del Administrador → 200 | 200 | 200 | ✅ |
| Menú del Administrador = filas de rolmenu en BD (6 opciones, mismo orden) <br><sub>/home,/dashboard,/admin/users,/admin/cashes,/admin/services,/admin/catalogs</sub> | OK | OK | ✅ |
| Menú del Gestor → 200 | 200 | 200 | ✅ |
| Menú del Gestor = filas de rolmenu en BD (4 opciones, mismo orden) <br><sub>/home,/manager/cashes,/manager/turns,/manager/users</sub> | OK | OK | ✅ |
| Menú del Cajero → 200 | 200 | 200 | ✅ |
| Menú del Cajero = filas de rolmenu en BD (3 opciones, mismo orden) <br><sub>/home,/cashier/cash,/cashier/clients</sub> | OK | OK | ✅ |
| Dashboard solo en el menú del administrador | OK | OK | ✅ |
| Procesos de caja y clientes solo en el menú del cajero | OK | OK | ✅ |
| Desactivar una opción en BD la retira del menú sin redeploy <br><sub>3 → 2</sub> | OK | OK | ✅ |

#### GET `/api/method-payments`

Roles: Admin, Gestor, Cajero (autenticado) · 5 escenarios · 5 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Listar → 200 | 200 | 200 | ✅ |

#### POST `/api/method-payments`

Roles: Admin · 11 escenarios · 11 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Crear válida → 201 | 201 | 201 | ✅ |
| Descripción duplicada → 400 | 400 | 400 | ✅ |
| Descripción vacía → 400 | 400 | 400 | ✅ |
| Descripción nula → 400 | 400 | 400 | ✅ |
| Descripción de 51 caracteres → 400 | 400 | 400 | ✅ |
| Descripción de 50 caracteres (máximo) → 201 | 201 | 201 | ✅ |
| Concurrencia: 6 altas simultáneas con la misma descripción → 1 sola en BD, sin 5xx <br><sub>201=1; BD=1</sub> | OK | OK | ✅ |

#### GET `/api/method-payments/{id}`

Roles: Admin, Gestor, Cajero (autenticado) · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Obtener → 200 | 200 | 200 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Eliminada → 404 | 404 | 404 | ✅ |

#### PUT `/api/method-payments/{id}`

Roles: Admin · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Actualizar → 200 | 200 | 200 | ✅ |
| Actualizar con descripción de otra → 400 | 400 | 400 | ✅ |
| Actualizar inexistente → 404 | 404 | 404 | ✅ |
| Actualizar vacía → 400 | 400 | 400 | ✅ |

#### DELETE `/api/method-payments/{id}`

Roles: Admin · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Eliminar (lógico) → 204 | 204 | 204 | ✅ |
| Persistencia: isdeleted=1 | OK | OK | ✅ |
| Eliminar de nuevo → 404 | 404 | 404 | ✅ |
| Forma de pago en uso por contratos vigentes → 400 | 400 | 400 | ✅ |

#### GET `/api/payments`

Roles: Admin, Cajero · 6 escenarios · 6 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Listar por contrato → 200 | 200 | 200 | ✅ |
| Lista solo los pagos (no anulados) del contrato = BD <br><sub>2</sub> | OK | OK | ✅ |

#### POST `/api/payments`

Roles: Cajero · 23 escenarios · 23 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Pago con monto por defecto (precio del servicio) → 201 | 201 | 201 | ✅ |
| Monto = precio del servicio, forma de pago del contrato, cajero | OK | OK | ✅ |
| Persistencia BD: pago y atención PS | OK | OK | ✅ |
| Pago con monto y forma de pago explícitos → 201 | 201 | 201 | ✅ |
| Monto redondeado a 2 decimales <br><sub>10.26</sub> | OK | OK | ✅ |
| Monto 0 → 400 | 400 | 400 | ✅ |
| Monto negativo → 400 | 400 | 400 | ✅ |
| Monto 0.001 (se redondearía a 0.00) → 400 | 400 | 400 | ✅ |
| Monto que excede DECIMAL(10,2) → 400 | 400 | 400 | ✅ |
| Monto no numérico → 400 | 400 | 400 | ✅ |
| Referencia de 101 caracteres → 400 | 400 | 400 | ✅ |
| Forma de pago inexistente → 404 | 404 | 404 | ✅ |
| Contrato SUS (no vigente) → 400 | 400 | 400 | ✅ |
| Contrato inexistente → 404 | 404 | 404 | ✅ |
| Otro cajero → 409 | 409 | 409 | ✅ |
| Turno no en atención → 400 | 400 | 400 | ✅ |
| Concurrencia: 5 pagos simultáneos → 5 registrados, sin 5xx <br><sub>201,201,201,201,201</sub> | OK | OK | ✅ |
| Pago sobre contrato cancelado → 400 | 400 | 400 | ✅ |
| Cajero 2 intenta registrar pago en la caja ocupada → 409 | 409 | 409 | ✅ |

#### GET `/api/payments/{id}`

Roles: Admin, Cajero · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Obtener → 200 | 200 | 200 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Pago anulado → 404 | 404 | 404 | ✅ |

#### DELETE `/api/payments/{id}`

Roles: Admin · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Admin anula pago (lógico) → 204 | 204 | 204 | ✅ |
| Persistencia: isdeleted=1 | OK | OK | ✅ |
| Anular de nuevo → 404 | 404 | 404 | ✅ |

#### GET `/api/services`

Roles: Admin, Gestor, Cajero (autenticado) · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Listar → 200 | 200 | 200 | ✅ |
| Filtrar activos → 200 | 200 | 200 | ✅ |
| Filtro active=true excluye inactivos | OK | OK | ✅ |

#### POST `/api/services`

Roles: Admin · 23 escenarios · 23 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Crear válido con equipos → 201 | 201 | 201 | ✅ |
| Servicio incluye nombre, descripción, equipos, velocidad y precio | OK | OK | ✅ |
| Nombre duplicado → 400 | 400 | 400 | ✅ |
| Nombre vacío → 400 | 400 | 400 | ✅ |
| Campos nulos → 400 | 400 | 400 | ✅ |
| Nombre de 101 caracteres → 400 | 400 | 400 | ✅ |
| Descripción de 151 caracteres → 400 | 400 | 400 | ✅ |
| Velocidad 0 → 400 | 400 | 400 | ✅ |
| Velocidad negativa → 400 | 400 | 400 | ✅ |
| Velocidad no numérica → 400 | 400 | 400 | ✅ |
| Precio 0 → 400 | 400 | 400 | ✅ |
| Precio negativo → 400 | 400 | 400 | ✅ |
| Precio 0.001 (se redondearía a 0.00) → 400 | 400 | 400 | ✅ |
| Precio que excede DECIMAL(10,2) → 400 | 400 | 400 | ✅ |
| Equipo de 51 caracteres → 400 | 400 | 400 | ✅ |
| Equipos duplicados/vacíos se depuran → 201 | 201 | 201 | ✅ |
| Equipos depurados = 2 | OK | OK | ✅ |
| Reutilizar el nombre de un servicio eliminado → 201 | 201 | 201 | ✅ |
| Concurrencia: 6 altas simultáneas con el mismo nombre → 1 creada, resto 400/409, sin 5xx <br><sub>409,201,409,409,409,409</sub> | OK | OK | ✅ |

#### GET `/api/services/{id}`

Roles: Admin, Gestor, Cajero (autenticado) · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Obtener → 200 | 200 | 200 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Eliminado → 404 | 404 | 404 | ✅ |

#### PUT `/api/services/{id}`

Roles: Admin · 9 escenarios · 9 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Actualizar y sincronizar equipos → 200 | 200 | 200 | ✅ |
| Equipo retirado eliminado lógicamente | OK | OK | ✅ |
| Nombre de otro servicio → 400 | 400 | 400 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Precio inválido → 400 | 400 | 400 | ✅ |

#### DELETE `/api/services/{id}`

Roles: Admin · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Eliminar servicio sin contratos (lógico) → 204 | 204 | 204 | ✅ |
| Persistencia: isdeleted=1, inactivo y equipos eliminados | OK | OK | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Servicio con contratos vigentes no se elimina → 400 | 400 | 400 | ✅ |

#### GET `/api/services/{id}/devices`

Roles: Admin, Gestor, Cajero (autenticado) · 5 escenarios · 5 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Listar equipos → 200 | 200 | 200 | ✅ |

#### POST `/api/services/{id}/devices`

Roles: Admin · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Agregar equipo → 200 | 200\|201 | 200 | ✅ |
| Nombre vacío → 400 | 400 | 400 | ✅ |
| Nombre de 51 caracteres → 400 | 400 | 400 | ✅ |
| Servicio inexistente → 404 | 404 | 404 | ✅ |

#### PUT `/api/services/{id}/devices/{deviceId}`

Roles: Admin · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Actualizar equipo → 200 | 200 | 200 | ✅ |
| Equipo de otro servicio → 404 | 404 | 404 | ✅ |
| Nombre vacío → 400 | 400 | 400 | ✅ |

#### DELETE `/api/services/{id}/devices/{deviceId}`

Roles: Admin · 6 escenarios · 6 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Eliminar equipo (lógico) → 204 | 204 | 204 | ✅ |
| Eliminar de nuevo → 404 | 404 | 404 | ✅ |

#### GET `/api/turns`

Roles: Admin, Gestor, Cajero (autenticado) · 11 escenarios · 11 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Gestor lista sus turnos (onlyMine) → 200 | 200 | 200 | ✅ |
| onlyMine: solo turnos asignados por el gestor | OK | OK | ✅ |
| Cajero lista turnos → 200 | 200 | 200 | ✅ |
| Cajero solo ve turnos de sus cajas (no los de la caja B) | OK | OK | ✅ |
| Filtro de fecha inválida → 400 | 400 | 400 | ✅ |
| Inyección SQL en statusId → 200 sin resultados | 200 | 200 | ✅ |
| statusId con inyección no devuelve registros | OK | OK | ✅ |

#### POST `/api/turns`

Roles: Admin, Gestor · 30 escenarios · 30 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Crear turno con tipo eliminado → 404 | 404 | 404 | ✅ |
| Gestor crea turno AC → 201 | 201 | 201 | ✅ |
| Código del turno: 2 letras del tipo + 4 dígitos (AC####) <br><sub>AC0009</sub> | OK | OK | ✅ |
| Turno nuevo en estado PEN asignado por el gestor | OK | OK | ✅ |
| Admin crea turno PS → 201 | 201 | 201 | ✅ |
| Código PS#### <br><sub>PS0003</sub> | OK | OK | ✅ |
| Secuencia: el siguiente AC incrementa en 1 <br><sub>AC0009 → AC0010</sub> | OK | OK | ✅ |
| Turno tipo CS → 201 con prefijo CS | 201 | 201 | ✅ |
| Prefijo CS <br><sub>CS0002</sub> | OK | OK | ✅ |
| Turno tipo CC → 201 con prefijo CC | 201 | 201 | ✅ |
| Prefijo CC <br><sub>CC0001</sub> | OK | OK | ✅ |
| Turno tipo CF → 201 con prefijo CF | 201 | 201 | ✅ |
| Prefijo CF <br><sub>CF0001</sub> | OK | OK | ✅ |
| Turno tipo CA → 201 con prefijo CA | 201 | 201 | ✅ |
| Prefijo CA <br><sub>CA0001</sub> | OK | OK | ✅ |
| Tipo en minúsculas (ac) → 400 | 400 | 400 | ✅ |
| Tipo inexistente (ZQ) → 404 | 404 | 404 | ✅ |
| Tipo de 3 letras → 400 | 400 | 400 | ✅ |
| Tipo nulo → 400 | 400 | 400 | ✅ |
| Inyección SQL en el tipo → 400 | 400 | 400 | ✅ |
| Caja inexistente → 404 | 404 | 404 | ✅ |
| Caja sin cajeros asignados → 400 | 400 | 400 | ✅ |
| Caja inactiva → 400 | 400 | 400 | ✅ |
| Concurrencia: 20 turnos simultáneos → 20 creados con códigos únicos <br><sub>creados=20; únicos=20; estados=201</sub> | OK | OK | ✅ |
| Concurrencia: códigos consecutivos sin huecos <br><sub>CA0005..CA0017</sub> | OK | OK | ✅ |
| Integridad BD: ningún código repetido en el mismo día | OK | OK | ✅ |

#### GET `/api/turns/{id}`

Roles: Admin, Gestor, Cajero (autenticado) · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Obtener → 200 | 200 | 200 | ✅ |
| Inexistente → 404 | 404 | 404 | ✅ |
| Cajero consulta un turno de una caja que no tiene asignada → 404/403 | 403\|404 | 404 | ✅ |
| Turno eliminado → 404 | 404 | 404 | ✅ |

#### PUT `/api/turns/{id}`

Roles: Admin, Gestor · 12 escenarios · 12 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Reasignar turno pendiente a otra caja → 200 | 200 | 200 | ✅ |
| Caja destino inexistente → 404 | 404 | 404 | ✅ |
| Caja destino inactiva → 400 | 400 | 400 | ✅ |
| Caja destino sin cajeros → 400 | 400 | 400 | ✅ |
| Turno inexistente → 404 | 404 | 404 | ✅ |
| O7: reasignar el turno pendiente a otra caja → 200 | 200 | 200 | ✅ |
| O7: el turno reasignado sigue PEN en la caja destino | OK | OK | ✅ |
| Reasignar un turno en atención → 400 | 400 | 400 | ✅ |

#### DELETE `/api/turns/{id}`

Roles: Admin, Gestor · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Eliminar turno pendiente (lógico) → 204 | 204 | 204 | ✅ |
| Persistencia: isdeleted=1 y estado ANU | OK | OK | ✅ |
| Eliminar de nuevo → 404 | 404 | 404 | ✅ |
| Eliminar un turno en atención → 400 | 400 | 400 | ✅ |

#### GET `/api/turns/queue/{cashId}`

Roles: Cajero · 7 escenarios · 7 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 409 | ✅ |
| Cola de la caja abierta → 200 | 200 | 200 | ✅ |
| Cola: solo turnos PEN/EAT de hoy de la caja | OK | OK | ✅ |
| Cola de una caja que el cajero no tiene abierta → 409 | 409 | 409 | ✅ |

#### POST `/api/turns/{id}/call`

Roles: Cajero · 13 escenarios · 13 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Cajero 2 (sin caja abierta) llama turno → 409 | 409 | 409 | ✅ |
| Cajero 1 llama turno de una caja ajena (B) → 409 | 409 | 409 | ✅ |
| Llamar turno inexistente → 404 | 404 | 404 | ✅ |
| Cajero 1 llama turno AC → 200 (EAT) | 200 | 200 | ✅ |
| Turno EAT con cajero y hora de llamado | OK | OK | ✅ |
| Llamar el mismo turno otra vez → 400 | 400 | 400 | ✅ |
| Llamar otro turno con uno en atención → 400 | 400 | 400 | ✅ |
| Concurrencia: 5 llamadas simultáneas → 1 turno EAT, resto 400 <br><sub>400,200,400,400,400</sub> | OK | OK | ✅ |
| Cajero 2 (asignado a la misma caja) intenta llamar mientras cajero 1 la opera → 409 | 409 | 409 | ✅ |

#### POST `/api/turns/{id}/finish`

Roles: Cajero · 10 escenarios · 10 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Cajero 2 finaliza turno de cajero 1 → 409 | 409 | 409 | ✅ |
| Finalizar turno no llamado → 400 | 400 | 400 | ✅ |
| Finalizar turno en atención → 200 (ATE) | 200 | 200 | ✅ |
| Turno ATE con hora de atención | OK | OK | ✅ |
| Finalizar de nuevo → 400 | 400 | 400 | ✅ |
| Cajero 1 finaliza su turno → 200 | 200 | 200 | ✅ |

#### POST `/api/turns/{id}/cancel`

Roles: Admin, Gestor, Cajero (autenticado) · 12 escenarios · 12 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Anular un turno ya atendido → 400 | 400 | 400 | ✅ |
| Cajero con la caja abierta anula turno PEN → 200 | 200 | 200 | ✅ |
| Anular turno ya anulado → 400 | 400 | 400 | ✅ |
| Cajero sin la caja abierta anula turno → 409 | 409 | 409 | ✅ |
| Gestor anula turno PEN → 200 | 200 | 200 | ✅ |
| Admin anula turno PEN → 200 | 200 | 200 | ✅ |
| Anular inexistente → 404 | 404 | 404 | ✅ |
| Gestor intenta anular un turno EN ATENCIÓN por un cajero → 400 | 400 | 400 | ✅ |

#### GET `/api/users`

Roles: Admin, Gestor · 14 escenarios · 14 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Admin lista usuarios → 200 | 200 | 200 | ✅ |
| Admin ve al administrador en el listado | OK | OK | ✅ |
| Gestor lista usuarios → 200 | 200 | 200 | ✅ |
| Gestor NO ve usuarios administradores | OK | OK | ✅ |
| Usuarios eliminados no aparecen en el listado | OK | OK | ✅ |
| Inyección SQL en search (' OR 1=1 --) → 200 sin resultados | 200 | 200 | ✅ |
| Inyección SQL en search no devuelve registros | OK | OK | ✅ |
| Filtro rolId con tipo incorrecto → 400 | 400 | 400 | ✅ |
| Filtro por rol y estado → 200 | 200 | 200 | ✅ |
| Filtro devuelve solo cajeros pendientes | OK | OK | ✅ |

#### POST `/api/users`

Roles: Admin, Gestor · 48 escenarios · 48 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Admin crea cajero válido → 201 | 201 | 201 | ✅ |
| Creado por admin queda ACT y aprobado | OK | OK | ✅ |
| La respuesta no expone el hash de la contraseña | OK | OK | ✅ |
| Persistencia: contraseña almacenada como hash BCrypt | OK | OK | ✅ |
| Admin crea gestor válido → 201 | 201 | 201 | ✅ |
| Rol administrador (1) no permitido → 400 | 400 | 400 | ✅ |
| Rol inexistente (99) → 400 | 400 | 400 | ✅ |
| Cuerpo vacío {} → 400 | 400 | 400 | ✅ |
| Todos los campos nulos → 400 | 400 | 400 | ✅ |
| JSON mal formado → 400 | 400 | 400 | ✅ |
| rolId con tipo incorrecto ("tres") → 400 | 400 | 400 | ✅ |
| Username de 7 caracteres → 400 | 400 | 400 | ✅ |
| Username de 8 caracteres (mínimo) → 201 | 201 | 201 | ✅ |
| Username de 20 caracteres (máximo) → 201 | 201 | 201 | ✅ |
| Username de 21 caracteres → 400 | 400 | 400 | ✅ |
| Username solo letras → 400 | 400 | 400 | ✅ |
| Username solo números → 400 | 400 | 400 | ✅ |
| Username con carácter especial (_) → 400 | 400 | 400 | ✅ |
| Username con espacio → 400 | 400 | 400 | ✅ |
| Username con tilde/ñ → 400 | 400 | 400 | ✅ |
| Username con inyección SQL (a1' OR '1'='1) → 400 | 400 | 400 | ✅ |
| Contraseña de 7 caracteres → 400 | 400 | 400 | ✅ |
| Contraseña de 8 caracteres (mínimo) → 201 | 201 | 201 | ✅ |
| Contraseña de 30 caracteres (máximo) → 201 | 201 | 201 | ✅ |
| Contraseña de 31 caracteres → 400 | 400 | 400 | ✅ |
| Contraseña sin número → 400 | 400 | 400 | ✅ |
| Contraseña sin mayúscula → 400 | 400 | 400 | ✅ |
| Correo con formato inválido → 400 | 400 | 400 | ✅ |
| Correo de 101 caracteres → 400 | 400 | 400 | ✅ |
| Nombre completo vacío → 400 | 400 | 400 | ✅ |
| Nombre completo de 101 caracteres → 400 | 400 | 400 | ✅ |
| Username duplicado → 400 | 400 | 400 | ✅ |
| Username duplicado con distinta capitalización → 400 | 400 | 400 | ✅ |
| Correo duplicado → 400 | 400 | 400 | ✅ |
| Username de un usuario eliminado lógicamente (no reutilizable) → 400 | 400 | 400 | ✅ |
| Correo de un usuario eliminado lógicamente (reutilizable) → 201 | 201 | 201 | ✅ |
| Nombre con contenido HTML/XSS se almacena como texto → 201 | 201 | 201 | ✅ |
| XSS: la API devuelve JSON (application/json), sin interpretar HTML | OK | OK | ✅ |
| Gestor crea cajero → 201 pendiente (PEN) | 201 | 201 | ✅ |
| Usuario creado por gestor queda PEN sin aprobación | OK | OK | ✅ |
| Gestor crea gestor → 201 pendiente (PEN) | 201 | 201 | ✅ |
| Gestor intenta crear administrador → 400 | 400 | 400 | ✅ |
| Concurrencia: 6 altas simultáneas con el mismo username → exactamente 1 creada, sin 5xx <br><sub>201,409,409,409,409,409</sub> | OK | OK | ✅ |
| Concurrencia: un solo registro en BD | OK | OK | ✅ |

#### GET `/api/users/pending`

Roles: Admin, Gestor · 10 escenarios · 10 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 200 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Admin ve todos los pendientes → 200 | 200 | 200 | ✅ |
| Admin ve pendientes del gestor 1 | OK | OK | ✅ |
| Gestor 1 ve sus pendientes → 200 | 200 | 200 | ✅ |
| Gestor 1 ve únicamente pendientes creados por él | OK | OK | ✅ |
| Gestor 2 consulta pendientes → 200 | 200 | 200 | ✅ |
| Gestor 2 NO ve pendientes del gestor 1 (recurso de otro usuario) | OK | OK | ✅ |

#### GET `/api/users/{id}`

Roles: Admin, Gestor · 10 escenarios · 10 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Obtener usuario existente → 200 | 200 | 200 | ✅ |
| Id inexistente → 404 | 404 | 404 | ✅ |
| Id no numérico → 404 (restricción de ruta) | 404 | 404 | ✅ |
| Usuario eliminado lógicamente → 404 | 404 | 404 | ✅ |
| Gestor consulta al administrador → 403 | 403 | 403 | ✅ |
| Usuario rechazado (eliminado lógicamente) → 404 | 404 | 404 | ✅ |

#### PUT `/api/users/{id}`

Roles: Admin · 16 escenarios · 16 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Actualización válida sin cambio de rol/contraseña → 200 | 200 | 200 | ✅ |
| Persistencia: nombre actualizado en BD | OK | OK | ✅ |
| Username duplicado de otro usuario → 400 | 400 | 400 | ✅ |
| Correo duplicado de otro usuario → 400 | 400 | 400 | ✅ |
| Username inválido → 400 | 400 | 400 | ✅ |
| Contraseña inválida → 400 | 400 | 400 | ✅ |
| Cambio a rol administrador → 400 | 400 | 400 | ✅ |
| Campos nulos → 400 | 400 | 400 | ✅ |
| Id inexistente → 404 | 404 | 404 | ✅ |
| Modificar al usuario administrador → 403 | 403 | 403 | ✅ |
| Gestor intenta actualizar → 403 | 403 | 403 | ✅ |
| Cambio de rol (cajero → gestor) → 200 | 200 | 200 | ✅ |

#### DELETE `/api/users/{id}`

Roles: Admin · 10 escenarios · 10 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Gestor intenta eliminar → 403 | 403 | 403 | ✅ |
| Admin elimina (lógico) → 204 | 204 | 204 | ✅ |
| Eliminación lógica: el registro persiste con isdeleted=1 | OK | OK | ✅ |
| Eliminación libera sus asignaciones de caja | OK | OK | ✅ |
| Eliminar de nuevo → 404 | 404 | 404 | ✅ |
| Eliminar al administrador → 403 | 403 | 403 | ✅ |

#### PATCH `/api/users/{id}/status`

Roles: Admin · 14 escenarios · 14 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Cambiar a INA → 200 | 200 | 200 | ✅ |
| Cambiar a BLO → 200 | 200 | 200 | ✅ |
| Cambiar a ACT → 200 (reinicia intentos) | 200 | 200 | ✅ |
| Estado PEN no asignable → 400 | 400 | 400 | ✅ |
| Estado inexistente → 400 | 400 | 400 | ✅ |
| Estado nulo → 400 | 400 | 400 | ✅ |
| Estado en minúsculas (act) → 400 | 400 | 400 | ✅ |
| Usuario pendiente: cambiar estado sin aprobar → 400 | 400 | 400 | ✅ |
| Id inexistente → 404 | 404 | 404 | ✅ |
| Administrador cambia su propio estado → 403 | 403 | 403 | ✅ |

#### POST `/api/users/{id}/approve`

Roles: Admin · 10 escenarios · 10 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Gestor intenta aprobar → 403 | 403 | 403 | ✅ |
| Admin aprueba usuario pendiente → 200 | 200 | 200 | ✅ |
| Aprobado: estado ACT, userApproval = admin y fecha de aprobación | OK | OK | ✅ |
| Aprobar usuario ya activo → 400 | 400 | 400 | ✅ |
| Aprobar id inexistente → 404 | 404 | 404 | ✅ |
| Concurrencia: 4 aprobaciones simultáneas → sin 5xx y usuario ACT <br><sub>200,200,200,200</sub> | OK | OK | ✅ |

#### POST `/api/users/{id}/reject`

Roles: Admin · 8 escenarios · 8 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 404 | ✅ |
| Rol Gestor NO autorizado → 403 | 403 | 403 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| Admin rechaza pendiente → 204 | 204 | 204 | ✅ |
| Persistencia: rechazado queda INA + isdeleted=1 (eliminación lógica, el registro existe) | OK | OK | ✅ |
| Rechazar usuario no pendiente → 400 | 400 | 400 | ✅ |
| Rechazar id inexistente → 404 | 404 | 404 | ✅ |

#### POST `/api/users/bulk`

Roles: Admin, Gestor · 17 escenarios · 17 OK

| Escenario | Esperado | Obtenido | Resultado |
|---|---|---|---|
| Sin token → 401 | 401 | 401 | ✅ |
| Rol Administrador autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Gestor autorizado (id inexistente / cuerpo vacío) | distinto de 401/403/5xx | 400 | ✅ |
| Rol Cajero NO autorizado → 403 | 403 | 403 | ✅ |
| CSV con filas válidas e inválidas → 200 | 200 | 200 | ✅ |
| Resultado: 5 filas, 2 creadas, 3 errores (formato, duplicado en archivo, rol admin) <br><sub>{"totalRows":5,"created":2,"errors":[{"row":4,"message":"El nombre de usuario debe contener letras y al menos un número, sin caracteres especiales."},{"row":5,"</sub> | OK | OK | ✅ |
| Reenviar el mismo CSV → 200 sin crear duplicados | 200 | 200 | ✅ |
| Reenvío: 0 creados <br><sub>0</sub> | OK | OK | ✅ |
| Archivo XLSX → 200 | 200 | 200 | ✅ |
| Gestor carga CSV → 200 (usuarios quedan PEN) | 200 | 200 | ✅ |
| Carga del gestor queda pendiente de aprobación <br><sub>{"totalRows":1,"created":1,"errors":[]}</sub> | OK | OK | ✅ |
| CSV solo con cabecera → 400 | 400 | 400 | ✅ |
| Extensión no soportada (.txt) → 400 | 400 | 400 | ✅ |
| XLSX corrupto → 400 | 400 | 400 | ✅ |
| Sin archivo (multipart vacío) → 400 | 400 | 400 | ✅ |
| JSON en lugar de multipart → 415 | 415 | 415 | ✅ |
| Archivo > 5 MB (límite RequestSizeLimit) → 413 o 400 | 413\|400 | 400 | ✅ |

#### Verificaciones transversales (inventario, base de datos, errores 5xx)

| Ámbito | Verificación | Resultado |
|---|---|---|
| Swagger | Inventario: 85 endpoints en Swagger, 85 en la matriz | ✅ |
| BD | Ninguna caja con más de 2 cajeros asignados | ✅ |
| BD | Solo cajeros en usercash | ✅ |
| BD | Ninguna caja con más de una sesión abierta | ✅ |
| BD | Ningún cajero con más de una caja abierta | ✅ |
| BD | Ningún usuario con más de una sesión de login activa <br><sub>0</sub> | ✅ |
| BD | Códigos de turno con formato XX0000 (CHECK) y únicos por día | ✅ |
| BD | Prefijo del turno = tipo de atención | ✅ |
| BD | Ningún cajero con más de un turno EAT | ✅ |
| BD | Todo contrato REN tiene un antecesor SUS con la misma fecha fin | ✅ |
| BD | Ningún contrato SUS sin sucesor | ✅ |
| BD | Identificaciones de cliente únicas (incluye eliminados) | ✅ |
| BD | Usernames únicos (incluye eliminados) | ✅ |
| BD | Todos los pagos con monto > 0 <br><sub>0</sub> | ✅ |
| BD | Todos los precios de servicio > 0 <br><sub>0</sub> | ✅ |
| BD | Cada pago tiene su atención PS en un turno | ✅ |
| BD | Contraseñas almacenadas como hash BCrypt | ✅ |
| BD | Tokens de recuperación guardados como hash SHA-256 (64 hex) | ✅ |
| BD | Los 4 SP y la función existen | ✅ |
| Global | Ninguna respuesta 5xx en toda la batería (0) <br><sub>[]</sub> | ✅ |

<!-- GEN:DETALLE:FIN -->
