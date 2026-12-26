# Changelog

Cambios relevantes de InternetCash, en el formato de [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).
El detalle de cada cambio, sus commits y su evidencia están en `docs/REFACTOR_PLAN.md` §9.

## [2.0.0] — sin publicar (rama `feat/internetcash-v2-mvp`)

Refactorización integral y evolución a MVP en 10 fases sobre la versión evaluada (`v1.0-evaluacion`).

### Cambios incompatibles

Afectan a los clientes de la API. El frontend, la colección Postman y los scripts de `audit/` se adaptaron en el mismo
commit que cada cambio.

- **Errores:** las respuestas de error siguen Problem Details (RFC 9457). El mensaje está en `detail` (antes
  `message`) e incluye un `code` estable y un `correlationId`.
- **Sesión:**
  - el token de acceso dura 15 minutos (antes 8 horas) y se renueva con `POST /api/auth/refresh`, mediante una cookie
    `HttpOnly` rotatoria;
  - fuera de `localhost` hace falta HTTPS.
- **Listados paginados en el servidor:** `GET` de usuarios, clientes, turnos, contratos, pagos y atenciones devuelve
  `{ items, page, pageSize, totalCount }` (20 por defecto, máximo 100).
- **Cargas masivas asíncronas:**
  - `POST /api/users/bulk` y `/api/clients/bulk` responden `202 Accepted` con el trabajo, que se consulta en
    `/api/imports/{id}`;
  - el archivo de usuarios **ya no lleva contraseñas**: cada usuario recibe una invitación por correo para fijar la
    suya.
- **Pagos:** se elimina `DELETE /api/payments/{id}`. Un pago se anula con `POST /api/payments/{id}/void {reason}`
  (solo el administrador).

### Añadido

- **Arqueo de caja:** fondo inicial al abrir; efectivo declarado frente al esperado, diferencia y observación al
  cerrar.
- **Comprobante de pago en PDF** (`GET /api/payments/{id}/receipt`).
- **Ingresos diarios** por caja, cajero y forma de pago.
- **Exportación CSV y XLSX** de pagos y turnos por rango, con protección contra inyección de fórmulas.
- **Historial del cliente:** contratos, cambios de servicio, pagos y atenciones.
- **Auditoría:**
  - registro de solo inserción de las acciones administrativas y financieras, protegido por un trigger;
  - pantalla de consulta con filtros (`GET /api/audit`).
- **Pagos idempotentes** con la cabecera `Idempotency-Key`: un reintento devuelve el mismo pago.
- **Cargas masivas en segundo plano:**
  - cola persistente en SQL, lotes de 500, lectura en streaming de CSV y XLSX, hasta 100 000 filas y 50 MB;
  - progreso, reporte CSV de errores, idempotencia por archivo y reanudación tras un reinicio.
- **Operación:**
  - límites de peticiones en login, recuperación, refresco y cargas;
  - health checks `/health/live` y `/health/ready`;
  - id de correlación;
  - logs JSON en producción.
- **Despliegue:**
  - perfil de producción `compose.prod.yml` con secretos obligatorios;
  - logins de base de datos separados para migrar y para operar;
  - modo `--migrate`;
  - scripts de respaldo y restauración verificados.
- **Mantenimiento:** limpieza horaria de los tokens caducados y retención de las cargas terminadas
  (`Imports:RetentionDays`, 90 días).
- **CI:**
  - workflows de GitHub Actions (build, formato, pruebas unitarias, de integración y E2E, auditoría de
    dependencias);
  - CodeQL, Dependency Review y Dependabot.
- **Pruebas:**
  - pruebas de integración con SQL Server real (Testcontainers), antes inexistentes;
  - E2E Playwright de los tres perfiles;
  - runner único `scripts/test-all.mjs`;
  - batería de 100 endpoints;
  - `SourceLayoutTests`: un tipo por archivo, con el nombre del archivo;
  - `scripts/verify-doc-refs.mjs`: comprueba los rangos de línea citados en la documentación.
- **Documentación:**
  - `docs/` (arquitectura, base de datos, seguridad, despliegue, pruebas, rendimiento, cargas masivas);
  - 10 ADR;
  - `docs/TECHNICAL_DEFENSE.md` (defensa técnica con rangos verificados) y `docs/REFACTOR_REPORT.md` (informe final);
  - `CLAUDE.md`.

### Cambiado

- **Backend:**
  - un tipo por archivo, DTO por módulo y constantes centralizadas;
  - comportamiento en las entidades (`Turn`, `User`, `Contract`, `Payment`) y objetos de valor (`Money`,
    `EmailAddress`, `Identification`, `TurnCode`);
  - reglas de arquitectura comprobadas con NetArchTest.
- **Frontend:**
  - migración a componentes standalone (0 NgModules);
  - fachadas por pantalla;
  - un patrón único de carga, error y vacío;
  - sin `any`;
  - componente mayor de 346 a 173 líneas;
  - accesibilidad Lighthouse 100 en las pantallas medidas;
  - estado de caja, cupos y cobros por forma de pago como componentes compartidos; límite de cajeros por caja en una
    constante.
- **Limpieza previa a la entrega:** sin envoltorios que solo delegan (`TurnRules`), código sin uso ni comentarios que
  citen el historial del plan; documentación sin secciones duplicadas; `Frontend/.vscode/` fuera del repositorio.
- **Rendimiento** (medido; ver `docs/PERFORMANCE.md`):
  - listados de 0,6–1,4 s a 9–17 ms con 100 000 registros;
  - dashboard de 1010 a 109 ms;
  - carga de 5 000 usuarios de 523 s a 2,1 s.
- **Recuperación de contraseña:** la solicitud se responde sin esperar a la base de datos ni al SMTP, así que su
  tiempo no revela si el correo existe.
- **Imágenes Docker:**
  - versiones fijadas;
  - nginx sin privilegios en el puerto 8080;
  - API y web con sistema de archivos de solo lectura y sin capacidades.

### Corregido

- Las cargas masivas truncaban sin aviso a 5 000 filas.
- Cargar 1 000 usuarios superaba el timeout de nginx: BCrypt se calculaba por fila.
- Detrás de un proxy, todos los clientes compartían la IP del proxy y el mismo límite de peticiones. Ahora
  `ForwardedHeaders:ForwardLimit` es configurable.
- La tarjeta «Recaudación» recortaba los importes grandes.
- Los archivos estáticos se servían sin las cabeceras de seguridad de nginx.
- `demo/seed-demo.mjs` no reconocía un entorno ya cargado con la API paginada.
- 21 archivos de backend volvían a declarar varios tipos (reintroducidos entre las fases 4 y 10).
- Una zona horaria inexistente en `App:TimeZone` se sustituía en silencio por UTC−5. Ahora la API no arranca.
- La salida del runner de pruebas y la evidencia guardada llevaban rutas absolutas del equipo.
- El E2E fallaba en CI (UTC) entre las 19:00 y las 24:00 de Ecuador: el navegador calculaba «hoy» con la fecha UTC.
  Ahora emula la zona del negocio.
- El frontend calculaba «hoy», los rangos por defecto y los límites del filtro de auditoría con la zona del navegador.
  Ahora usa la zona del negocio (`shared/utils/dates.ts`), sea cual sea la del equipo del usuario.

### Seguridad

- Paquete transitivo vulnerable `Microsoft.Bcl.Cryptography` actualizado a 10.0.16.
- Swagger solo en Development.
- Los logs de correo no incluyen el destinatario.
- La ruta y el id de correlación se registran sin saltos de línea (`LogSanitizer`).
- `X-Forwarded-For` solo se acepta desde proxies conocidos.
- Los enlaces de recuperación e invitación llevan el token en el fragmento (`#token=`), no en la query: ya no queda
  en los logs de nginx ni del proxy TLS. Los enlaces con `?token=` siguen funcionando, y nginx los registra sin la
  query (ni en la línea de la petición ni en el `Referer`).
- Content-Security-Policy (`script-src 'self'`) y `Permissions-Policy` en la aplicación. Coste medido en
  `docs/PERFORMANCE.md`.
- Historial de Git revisado con `gitleaks`: sin secretos reales que rotar.
- Riesgos aceptados y su justificación en `docs/SECURITY.md`. Entre ellos, 18 avisos de `npm audit` en herramientas
  de desarrollo de Angular, que no llegan al bundle.

## [1.0.0] — 2026-12-04 (`v1.0-evaluacion`)

Versión presentada a la evaluación técnica:

- **Backend:** .NET 10 Onion con 85 endpoints, procedimientos almacenados para las operaciones con concurrencia y
  JWT con sesión validada en la base de datos.
- **Frontend:** Angular 21 con NgModules.
- **Funcionalidades:** carga masiva síncrona, Docker Compose y E2E con Puppeteer.

Resultados y limitaciones en `FINAL_REPORT.md` y `AUDIT_REPORT.md`.
