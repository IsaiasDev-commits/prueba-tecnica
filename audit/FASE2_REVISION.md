# Fase 2 — Revisión de observaciones pendientes (seguridad, privacidad y permisos)

Fecha: 2026-12-04 (UTC). Continúa `AUDIT_REPORT.md` (observaciones O1–O9). Solo backend, pruebas, Postman y scripts de
auditoría: **no se modificó el frontend ni el diseño visual** de la sesión de rediseño (sin cambios en `Frontend/` desde
las 22:19 locales; esa sesión estuvo inactiva durante esta fase). No se reinició ni recreó ningún contenedor ajeno; las
pruebas corrieron en un entorno nuevo `icash-fase2` (API :5400, SQL :1437, Mailpit :8029, volumen propio).

## 1. Las nueve observaciones, clasificadas por gravedad

No hay observaciones críticas ni altas.

| # | Gravedad | Categoría | Observación | Evidencia | ¿Obligatoria antes de la entrega? | Estado |
|---|---|---|---|---|---|---|
| O2 | **Media** | Seguridad / exposición de información | Enumeración de usuarios en el login por **tres canales**: código (401 inexistente / 403 bloqueado, pendiente o inactivo), mensaje ("Intentos restantes: 2", "El usuario está bloqueado"…) y **tiempo** (4 ms si no existe frente a 187 ms si existe). Además, una cuenta bloqueada revelaba su estado a cualquiera. | `audit/evidence/phase2-enumeration-before.txt` | **Sí** (expone información a no autenticados) | ✅ Corregida |
| O3 | **Media** | Privacidad / permisos | `GET /api/contracts`, `/api/payments` y `/api/attentions` (con nombre e **identificación** del cliente) accesibles para el **gestor**, que no tiene acceso a `/api/clients`. | Gestor → 200, 5 contratos con `clientIdentification` | **Sí** (datos personales sin necesidad funcional) | ✅ Corregida |
| O4 | Media | Seguridad (infraestructura) | Sin limitación de tasa por IP: un atacante puede bloquear cuentas conocidas (3 intentos) o probar una contraseña común contra muchos usuarios. | Lectura de configuración (`Program.cs`) | No (mejora; añadirla es funcionalidad nueva). Recomendada para producción, junto con un proxy/WAF | Pendiente (recomendación) |
| O7 | Baja | Integridad funcional | Desactivar una caja (`PUT active=false`) no verifica turnos pendientes (el `DELETE` sí). El turno queda en PEN sin poder atenderse, pero el gestor puede reasignarlo o anularlo. | `audit/evidence/phase2-o7.txt` (desactivar → 200; abrir la caja → 400; turno PEN) | No (recuperable, sin pérdida de datos) | Pendiente (corrección de 2 líneas disponible si se autoriza) |
| O6 | Baja | Seguridad (XSS) | La API guarda y devuelve texto literal en JSON; la protección depende del escape de Angular. | `grep`: el frontend no usa `innerHTML`, `outerHTML`, `bypassSecurityTrust*` ni `DomSanitizer` → todo se renderiza por interpolación escapada | No | Pendiente de confirmación visual en el recorrido E2E final |
| O5 | Baja | Diseño | La recuperación de contraseña desbloquea a un usuario BLO. | AUDIT_REPORT bloque 04 | No (requiere acceso al correo; documentado) | Aceptada |
| O1 | Baja | Interoperabilidad | Fechas UTC sin designador "Z". | AUDIT_REPORT O1 | No (compensado por `UtcDatesInterceptor`; cambiarlo rompe el contrato) | Aceptada |
| O9 | Baja | Documentación | README/PLAN con cifras antiguas (65 xUnit, 141 Postman). | — | Sí, en la integración final | Pendiente de autorización (punto 6) |
| O8 | Informativa | Concurrencia | Aprobaciones simultáneas devuelven 4 × 200 con estado final consistente. | AUDIT_REPORT bloque 05 | No | Aceptada |

Hallazgo adicional de esta fase (baja, informativa): `GET /api/users` expone al gestor correo, último acceso e intentos
fallidos de cajeros y gestores. El gestor sí necesita listar cajeros para asignarlos a cajas (PDF), por lo que se mantiene;
se documenta como candidato a una proyección reducida si se quisiera endurecer más.

## 2. Corrección de O2 — Login sin enumeración

Regla aplicada (`AuthAppService.LoginAsync`): **mientras no se acredite la contraseña, la respuesta es idéntica** —
401 y el mensaje "Usuario o contraseña incorrectos. Tras 3 intentos fallidos la cuenta se bloquea; si no recuerda su
contraseña, use «¿Olvidó su contraseña?»."— para un usuario inexistente, eliminado, bloqueado, pendiente o inactivo, o con
una contraseña incorrecta.

- Usuario inexistente: se ejecuta una verificación BCrypt de relleno para igualar el tiempo de respuesta.
- El tercer fallo bloquea la cuenta **sin anunciarlo** (antes devolvía un 403 informando el bloqueo). **Actualización 11/12:** a petición del usuario, el bloqueo vuelve a informarse con «Cuenta bloqueada. Por favor, contacte con el administrador.» (403); ver más abajo.
- **Cuenta bloqueada o con los intentos agotados:** responde igual acierte o no la contraseña. Al revisar mi primera
  versión detecté que, si el estado se revelaba tras una contraseña correcta, una cuenta bloqueada seguía sirviendo de
  oráculo de contraseñas sin límite; por eso nunca revela su estado. Se desbloquea con la recuperación de contraseña, que
  es lo que indica el mensaje.
- Cuentas pendientes o inactivas: los fallos también cuentan; **solo con la contraseña correcta** y menos de 3 fallos
  se informa "pendiente de aprobación" o "inactivo" (403). Así se mantiene la información útil para el usuario legítimo
  sin dar pistas a quien no conoce la contraseña.
- Aprobar a un usuario reinicia su contador de intentos (como ya hacía reactivarlo con `ACT`).
- El frontend no requiere cambios: la pantalla de login muestra el mensaje del servidor y ya tiene el enlace
  «¿Olvidó su contraseña?». Cambio visible: un usuario bloqueado ve el mensaje genérico en lugar de "El usuario está bloqueado".

| Caso (contraseña incorrecta) | Antes | Después |
|---|---|---|
| Usuario inexistente | 401 · 4 ms · mensaje genérico | 401 · 111 ms · mensaje genérico |
| Existente activo | 401 · 187 ms · "Intentos restantes: 2" | 401 · 118 ms · mismo mensaje |
| Bloqueado | 403 · "El usuario está bloqueado…" | 401 · 113 ms · mismo mensaje |
| Pendiente | 403 · "pendiente de aprobación" | 401 · 116 ms · mismo mensaje |
| Inactivo | 403 · "El usuario está inactivo" | 401 · 115 ms · mismo mensaje |

Fuentes: `audit/evidence/phase2-enumeration-before.txt` y `phase2-enumeration-after.txt` (medianas de 7 peticiones).

## 3. Corrección de O3 — Mínimo privilegio sobre datos de clientes

Análisis frente al PDF:

- El **gestor** "asigna a los cajeros a las cajas y asigna los turnos por caja", y en el frontend tiene la interfaz de
  asignación de turnos y la bienvenida con sus pendientes de aprobación. **Ningún requisito le asigna contratos, pagos ni
  datos de clientes**: el mantenimiento de clientes es "SOLO PARA CAJERO" y los procesos de caja también.
- El frontend solo consume `ContractsApi`, `PaymentsApi`, `AttentionsApi` y `ClientsApi` desde el módulo del cajero
  (`cash-process.component.ts`, `clients.component.ts`); el módulo del gestor no los usa.
- El **administrador** conserva la lectura: es el rol que puede eliminar contratos, pagos y atenciones (necesita
  consultarlos) y ya tenía acceso a `/api/clients`. Los indicadores del dashboard no dependen de estos endpoints.

Cambio: `[Authorize(Roles = "CAJERO,ADMINISTRADOR")]` en los 6 `GET` de `/api/contracts`, `/api/payments` y
`/api/attentions` (`OperationsControllers.cs`), el mismo criterio que `/api/clients`. Los turnos siguen accesibles para el
gestor (no contienen datos de clientes y los necesita). Resultado: gestor → 403 en los tres recursos; cajero y
administrador → 200.

## 4. Pruebas ejecutadas en esta fase (entorno `icash-fase2`, BD nueva)

| Suite | Resultado | Evidencia |
|---|---|---|
| xUnit | **73/73** (71 + 2 nuevas: no enumeración y estado del pendiente solo con contraseña correcta; 1 prueba existente actualizada porque el tercer fallo ahora devuelve 401) | ejecución con `./dn.sh dotnet test InternetCash.sln` |
| Batería de endpoints | **988/988** (976 + 12 nuevas de no enumeración, tiempo y concurrencia del bloqueo; matriz de roles actualizada para los 6 GET) | `audit/evidence/phase2-endpoint-audit.txt` |
| Newman | **171 peticiones / 228 aserciones / 0 fallos** (+6 peticiones en el folder 15) | `audit/evidence/phase2-newman.txt` |
| Concurrencia | **14/14** | `audit/evidence/phase2-concurrency.txt` |

Ventana de ejecución: 2026-12-04 04:27:23Z – 04:28:45Z. Vitest, la compilación de producción y el recorrido E2E en Chrome
**no se ejecutaron en esta fase**: dependen del frontend del rediseño y forman parte de la integración final (punto 6),
pendiente de autorización.

## 5. Archivos modificados en esta fase

- `Backend/src/InternetCash.Application/Services/AuthAppService.cs` (O2)
- `Backend/src/InternetCash.Application/Services/UserAppService.cs` (reinicio de intentos al aprobar)
- `Backend/src/InternetCash.Api/Controllers/OperationsControllers.cs` (O3)
- `Backend/tests/InternetCash.Tests/ServiceTests.cs` (1 prueba actualizada y 2 nuevas)
- `audit/endpoint-audit.mjs`, `Postman/InternetCash.postman_collection.json` (folder 15: +6 peticiones)

`AUDIT_REPORT.md` refleja el estado de la primera fase; las cifras definitivas irán en `FINAL_REPORT.md`.
