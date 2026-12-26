# Seguridad

Este documento recoge los controles de seguridad de InternetCash 2.0, dónde están en el código, cómo se verifican y
los riesgos que se aceptan. Los hallazgos de partida (S1–S11) están en `docs/REFACTOR_PLAN.md` §2.7. Su corrección se
registra en §9.5 (fase 4) y en la sección de la fase 10.

## Resumen de hallazgos

| # | Hallazgo inicial | Estado | Dónde |
|---|---|---|---|
| S1 | JWT de 8 h en `localStorage` | ✅ Token de acceso de 15 min en memoria + refresco rotatorio en cookie `HttpOnly` | [ADR 0003](adr/0003-session-tokens.md) |
| S2 | Sin límite de peticiones | ✅ Login, recuperación, refresco y cargas masivas con límite | `Api/Infrastructure/RateLimitPolicies.cs` |
| S3 | Paquete transitivo vulnerable | ✅ `Microsoft.Bcl.Cryptography` 10.0.16; CI falla ante paquetes vulnerables | `.github/workflows/ci.yml` |
| S4 | Swagger en todos los entornos | ✅ Solo en Development | `Program.cs` |
| S5 | Enumeración de correos por tiempo de respuesta | ✅ La solicitud se encola y se responde sin esperar (0,5 ms frente a 0,5 ms) | `PasswordResetQueue` |
| S6 | Sin auditoría | ✅ `auditlog` de solo inserción, en la misma transacción que el cambio | [ADR 0004](adr/0004-audit-log.md) |
| S7 | IP del proxy en lugar de la del cliente | ✅ `ForwardedHeaders` solo desde proxies conocidos, con `ForwardLimit` configurable | `ForwardedHeadersSetup.cs` |
| S8 | Sin correlación de logs | ✅ `X-Correlation-Id` en logs, errores y auditoría | `CorrelationId.cs` |
| S9 | nginx como root, imágenes sin versión fija | ✅ Imágenes fijadas, usuarios sin privilegios, sistema de archivos de solo lectura | [ADR 0010](adr/0010-deployment-least-privilege-and-recovery.md) |
| S10 | Credenciales de desarrollo en el repositorio | ✅ Mitigado: la API no arranca fuera de Development con ellas; producción exige secretos propios | `DevelopmentCredentials.cs`, `compose.prod.yml` |
| S11 | Correo del destinatario en los logs | ✅ Los logs de correo no incluyen el destinatario (ni enmascarado) | `EmailDispatcher`, `EmailLogPrivacyTests` |

## Autenticación y sesión

```mermaid
sequenceDiagram
    participant B as Navegador (Angular)
    participant N as nginx
    participant A as API
    participant D as SQL Server
    B->>N: POST /api/auth/login {usuario, contraseña}
    N->>A: (X-Forwarded-For)
    A->>A: Límite: 10/min por IP
    A->>D: Usuario con bloqueo de fila (serializa intentos)
    A->>A: BCrypt.Verify (hash ficticio si el usuario no existe)
    A->>D: Cierra sesiones previas, crea usersession y refreshtoken (hash)
    A-->>B: 200 {accessToken 15 min} + Set-Cookie ic_refresh (HttpOnly, Secure, SameSite=Strict, Path=/api/auth)
    Note over B: Token de acceso solo en memoria
    B->>A: POST /api/auth/refresh (cookie + Origin)
    A->>A: Origin en la lista de orígenes permitidos
    A->>D: Marca el token como usado y emite el siguiente (rotación)
    A-->>B: 200 {accessToken} + nueva cookie
    Note over A,D: Si se presenta un token ya usado: reutilización, se revoca la sesión entera
```

| Control | Detalle | Verificación |
|---|---|---|
| Contraseñas | BCrypt con factor 11. Política: 8–30 caracteres, al menos un número y una mayúscula (`Domain/Rules/UserRules.cs`) | `DomainRulesTests` |
| Sin enumeración de usuarios | Sin la contraseña correcta, un usuario inexistente, pendiente o inactivo recibe la misma respuesta (401, mismo mensaje), y se calcula BCrypt contra un hash ficticio para igualar el tiempo. El estado «pendiente» solo se revela con la contraseña correcta | `AuthServiceTests`, E2E `01-auth.spec.ts`, batería de endpoints |
| Bloqueo de cuenta | Al tercer intento fallido (`SecurityPolicy.MaxFailedAttempts`), 403. Lo desbloquea el administrador o la recuperación de contraseña. El límite por IP impide bloquear cuentas ajenas en masa | `AuthServiceTests`, E2E `06-account.spec.ts` |
| Sesión única | Iniciar sesión cierra las anteriores. Cada petición valida que la sesión siga activa (8 h como máximo), así que el cierre de sesión es real | `AuthServiceTests`, `RefreshTokenTests` |
| Token de acceso | JWT HS256 de 15 min, solo en memoria (no en `localStorage`). La clave debe tener 32 caracteres o más | ADR 0003 |
| Token de refresco | 256 bits aleatorios, guardado como SHA-256, rotación en cada uso y revocación de la sesión si se reutiliza. Cookie `HttpOnly; Secure; SameSite=Strict` limitada a `/api/auth` y comprobación de `Origin` contra CSRF | `RefreshTokenTests` (8) |
| Varias pestañas | Las pestañas comparten la renovación con Web Locks para no presentar dos veces el mismo token | `auth-session.spec.ts` y prueba negativa en `docs/evidence/phase4/d2-browser/` |
| Invalidación | Cambiar el rol o la contraseña, desactivar o eliminar al usuario cierra sus sesiones y devuelve sus turnos en atención a la cola | `AuditRegressionTests`, batería de endpoints |
| Recuperación de contraseña | Token de un solo uso, hash SHA-256, 30 min, consumido de forma atómica. La respuesta no depende de si el correo existe. El enlace lleva el token en el fragmento (`#token=`), que el navegador no envía al servidor: no queda en los logs de nginx ni del proxy TLS. La pantalla lo retira de la barra de direcciones y del historial al leerlo. Los enlaces anteriores con `?token=` siguen siendo válidos hasta que caducan, y nginx registra las rutas `/auth/` y su `Referer` sin la query ([evidencia](evidence/phase12/legacy-reset-link-logs.txt)) | `AuthServiceTests`, `PasswordRecoveryTimingTests`, `reset-password.component.spec.ts`, E2E `06-account.spec.ts` |
| Cargas de usuarios (D-3) | Los archivos no llevan contraseñas. Cada usuario recibe una invitación para fijar la suya. Las cuentas sin contraseña llevan el marcador `!`, que no corresponde a ningún hash válido | `UserImportTests`, [ADR 0006](adr/0006-background-imports.md) |

## Autorización

- **Roles:** cada endpoint declara los roles permitidos (`[Authorize(Roles = …)]`). `AuthorizationMatrixTests`
  recorre por reflexión todos los endpoints con un usuario anónimo y con los 3 roles. Si se añade un endpoint
  anónimo que no esté en la lista fija, la prueba falla.
- **Datos propios:** un cajero solo opera sobre turnos de sus cajas y sobre su sesión de caja abierta. El gestor no
  ve contratos, pagos ni atenciones, que contienen datos personales de clientes.
- **Menú:** se genera desde la base de datos según el rol. Ocultar opciones en Angular es comodidad; quien autoriza
  es la API.

## Entrada de datos y archivos

| Riesgo | Control |
|---|---|
| Inyección SQL | Solo consultas parametrizadas (LINQ de EF Core y `ExecuteSqlInterpolated`). No hay SQL concatenado. En los scripts `.sh`, los valores van como variables de `sqlcmd` y `QUOTENAME` |
| Validación | Reglas en el dominio (`Domain/Rules`, objetos de valor `Money`, `EmailAddress`, `Identification`) y respuesta 400 `validation_failed` con el detalle por campo |
| Archivos de carga | Solo `.xlsx` y `.csv`, comprobados por la firma del contenido y no por la extensión. Máximo 50 MB y 100 000 filas. El ZIP de un XLSX se limita a 10 000 entradas, una relación de compresión de 200 y 512 MB descomprimidos (bombas ZIP). Los archivos se guardan con un nombre aleatorio, nunca con el que envía el usuario |
| Inyección de fórmulas en CSV y Excel | Las celdas exportadas que empiezan por `=`, `+`, `-`, `@`, tabulador o retorno de carro llevan un apóstrofo delante (`CsvTabularWriter`) |
| XSS | Angular escapa las plantillas y no se usa `innerHTML`. La batería de endpoints envía cargas XSS (`<script>`, `<img onerror>`) y comprueba que se guardan y se devuelven como texto en JSON |
| Tamaño de petición | nginx limita el cuerpo a 10 MB (51 MB en los dos endpoints de carga); la API responde 413 `payload_too_large` |

## Errores, logs y auditoría

- **Problem Details (RFC 9457):** las respuestas de error incluyen un `code` estable y un `correlationId`. Una
  excepción no controlada devuelve 500 `internal_error` sin mensaje ni traza en ningún entorno. `ErrorContractTests`
  lo comprueba con una excepción que lleva una cadena de conexión en el mensaje.
- **Logs:** JSON en producción, con el id de correlación en el ámbito. No se registran contraseñas, tokens ni cuerpos
  de petición, ni direcciones de correo: los envíos se identifican por el asunto o el id de la invitación. La ruta de
  la petición se registra codificada (`ToUriComponent`) y, como el id de correlación, pasa por `LogSanitizer.SingleLine`,
  que quita los saltos de línea: un valor enviado por el cliente no puede falsear líneas del log.
- **Auditoría:** las acciones administrativas y financieras (usuarios, pagos y anulaciones, contratos, cajas y
  arqueos, cargas masivas) guardan quién, qué, cuándo, desde qué IP, con qué correlación, y el antes y después sin
  secretos. Se escribe en la misma transacción que el cambio. El trigger `tr_auditlog_append_only` rechaza `UPDATE`
  y `DELETE`, y el login de la aplicación en producción no puede desactivarlo
  ([evidencia](evidence/phase10/prod-profile-test.txt)).

## Transporte y cabeceras

- **nginx:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy` y `server_tokens off` en
  todas las respuestas, también en los archivos estáticos (corregido en la fase 10).
- **CSP del documento:** `script-src 'self'`, sin orígenes externos, `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'` y `frame-ancestors 'none'`, más `Permissions-Policy` que niega cámara, micrófono,
  geolocalización, pagos y USB. Para que no haya scripts en línea se desactivó `inlineCritical` en el build: el coste
  medido está en [`PERFORMANCE.md`](PERFORMANCE.md#csp-y-css-crítico). Lo comprueba el E2E `01-auth.spec.ts`, y el
  resto de la suite E2E falla ante cualquier error de consola, incluidas las violaciones de CSP.
- **CORS:** lista blanca de orígenes (`Cors__Origins`).
- **HTTPS:** lo termina un proxy TLS delante de nginx; ver [`DEPLOYMENT.md`](DEPLOYMENT.md#tls). La cookie de
  refresco es `Secure`, así que fuera de `localhost` la aplicación no funciona sin HTTPS. HSTS lo añade el proxy TLS.

## Infraestructura

| Control | Detalle |
|---|---|
| Contenedores sin privilegios | API con uid 1654, nginx con uid 101, SQL Server con uid 10001 |
| Sistema de archivos de solo lectura | API y web con `read_only: true` y `tmpfs` en `/tmp` |
| Capacidades | `cap_drop: [ALL]` y `no-new-privileges` en API y web; `no-new-privileges` en SQL Server |
| Imágenes fijadas | Versión exacta de cada imagen base (`sdk:10.0.405`, `aspnet:10.0.16`, `nginx-unprivileged:1.31.7-alpine3.24`, `node:22.23.5-alpine3.24`, `mssql 2022-CU28-GDR1`, `mailpit v1.34.1`); Dependabot propone las actualizaciones |
| Exposición de red en producción | Solo nginx publica un puerto, en `127.0.0.1` por defecto, detrás del proxy TLS. SQL Server, la API y Mailpit no se publican |
| Mínimo privilegio en la base de datos | Login migrador (`db_owner`) separado del login de la API (lectura, escritura y `EXECUTE`, sin DDL) |
| Secretos | Ninguno en el repositorio para producción. `compose.prod.yml` exige `SA_PASSWORD`, `JWT_KEY`, las contraseñas de los logins y la del administrador desde `.env.prod`, que está en `.gitignore`, y se niega a arrancar si falta alguno |

## Cadena de suministro y CI

- **CI (`.github/workflows/ci.yml`):** build con `-warnaserror`, `dotnet format --verify-no-changes` y el job falla si
  NuGet informa paquetes vulnerables. También ejecuta `npm audit --omit=dev --audit-level=high` de Frontend y E2E.
- **CodeQL** (`codeql.yml`): C# y TypeScript con el conjunto `security-and-quality`, semanal y en cada PR.
- **Dependency Review** (`dependency-review.yml`): bloquea los PR que añaden dependencias con vulnerabilidades altas
  o licencias GPL/AGPL.
- **Historial de Git:** `gitleaks` sobre los 138 commits que tenían entonces todas las ramas (136 de la rama y 2 de la versión 1) encontró 4 coincidencias, todas falsos
  positivos o credenciales de desarrollo públicas que `DevelopmentCredentials` bloquea fuera de Development. Nunca se
  versionó un `.env` real, una clave ni un certificado. No hay que rotar ningún secreto
  ([evidencia](evidence/phase12/)).
- **Acciones fijadas por SHA** y permisos mínimos (`contents: read`) en cada workflow.

## Riesgos aceptados

| Riesgo | Motivo | Revisión |
|---|---|---|
| 18 avisos de `npm audit` en herramientas de desarrollo del frontend (5 altos: `beasties`, `css-select`, `domutils`, `htmlparser2`, `tar`), que llegan con `@angular/build` y `@angular/cli` | No forman parte del bundle publicado: las dependencias de producción tienen 0 avisos. Corregirlos exige Angular 22 o versiones incompatibles. Se ejecutan solo en el build, con código propio como entrada | Al actualizar a Angular 22 (Dependabot lo propondrá) |
| `style-src 'unsafe-inline'` en la CSP | Angular inserta los estilos de cada componente en elementos `<style>`. Con estilos en línea un atacante puede alterar la presentación, pero no ejecutar código: `script-src` no admite nada en línea | Nonces de estilo (`ngCspNonce`) si nginx pasa a generar la página |
| Certificado de SQL Server sin validar (`TrustServerCertificate=True`, con `Encrypt=True`) | SQL Server no publica puertos y el tráfico no sale de la red Docker del servidor. Validarlo exigiría una CA propia montada en dos contenedores sin reducir un riesgo real en esta topología | Obligatorio validarlo si la base pasa a otra máquina ([`DEPLOYMENT.md`](DEPLOYMENT.md#tls)) |
| Idempotencia de pagos opcional | Un cliente de la API que no envíe `Idempotency-Key` podría duplicar un pago. El frontend siempre la envía | Hacerla obligatoria es un cambio incompatible |
| `msdb` accesible como `guest` para el login de la aplicación | Es la configuración por defecto de SQL Server. La consulta de prueba no devolvió filas de historial | Revocar en un endurecimiento del servidor de base de datos |
| Colas en memoria (correo y recuperación) | Si la API se reinicia, se pierden las pendientes. El usuario puede pedir el enlace otra vez | Pasar a la cola persistente si hace falta |
| Límites de peticiones en memoria | Valen para una sola instancia de la API | Un almacén compartido si se escala horizontalmente |

## Limitaciones de la verificación

- No se ha hecho una prueba de penetración externa ni un análisis DAST. La verificación consiste en pruebas
  automatizadas, en la batería de 1104 comprobaciones de endpoints y en revisión de código.
- CodeQL y Dependency Review están configurados y pasan `actionlint`, pero no se han ejecutado en GitHub, porque el
  repositorio no se ha publicado sin autorización.
- No se ha probado el despliegue detrás de un proxy TLS real con certificado público. Sí se probó
  `ForwardLimit=2` (proxy TLS + nginx) en `RateLimitingTests`.

## Informar de una vulnerabilidad

No abra una issue pública. Escriba al responsable del repositorio con la descripción, los pasos para reproducirla y
el impacto. Las credenciales de desarrollo de este documento y de `.env.example` son públicas a propósito: no son una
vulnerabilidad.
