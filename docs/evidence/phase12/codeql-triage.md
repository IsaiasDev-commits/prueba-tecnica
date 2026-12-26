# Clasificación de las alertas de CodeQL del PR de entrega

Origen: comprobación «CodeQL» del commit `075e289` (rama `entrega/internetcash-v2`, PR #1), 77 alertas leídas de la API
pública de GitHub. Ninguna está en código generado: no hay alertas en `Migrations/` ni en `obj/`.

| Regla | Nº | Clasificación | Acción |
|---|---|---|---|
| Uncontrolled data used in path expression | 6 | **Real** | Los servidores de los 3 scripts de evidencia unían la URL a `dist` sin normalizarla (`GET /../..` salía de la carpeta) y escuchaban en todas las interfaces. Ahora resuelven la ruta, comprueban que siga dentro y escuchan solo en `localhost` |
| Potential file system race condition | 3 | **Real** | Los mismos scripts hacían `stat` y después `readFile`. Ahora leen directamente y, si falla, sirven `index.html` |
| Incomplete string escaping | 1 (+1) | **Real** | `verify-doc-refs.mjs` solo escapaba `$` al construir una expresión regular: `a.b` coincidía con `axb`. `build-report.mjs` (señalado en el informe del PR) no escapaba `\` antes de `\|` en las celdas Markdown |
| Exposure of private information | 7 | **Real (parcial)** | Todo pasaba por `EmailAddressMasking`, pero la máscara dejaba la primera letra y el dominio completo. Los logs ya no incluyen el destinatario y la clase se eliminó. `EmailLogPrivacyTests` lo comprueba |
| Log entries created from user input | 8 | 1 real, 7 falsos positivos | `PasswordResetQueue` registraba el correo recibido: corregido con lo anterior. `Request.Path` es un `PathString` que se imprime codificado (comprobado: `\r\n` sale como `%0D%0A`). Ahora se usa `ToUriComponent()` explícito. `CorrelationId` solo llega al log si cumple `^[A-Za-z0-9._-]{1,64}$` |
| Call to Path.Combine may drop earlier arguments | 8 | Falsos positivos (+1 refuerzo) | El segundo argumento es una constante, un `Guid` o un nombre validado con expresión regular. `ImportFileStore.SaveAsync` dependía de que quien llama validara la extensión: ahora la comprueba él también (`ImportFileStoreTests`, con control negativo) |
| Missing Dispose call on local IDisposable | 11 | **Real (pruebas)** | `using` en comandos SQL, peticiones HTTP, contenido y flujos. `BadLoginAsync` y `RefreshAsync` pasan a `async`/`await`: con `using` y sin `await` se liberaba la petición antes de enviarla |
| Useless upcast | 6 | 4 reales, 2 falsos positivos | Las 4 de `DomainModelTests` se quitaron (mismo tipo inferido). En el tipo anónimo de `PaymentIdempotencyTests` (CS0828) y en el `Aggregate` de `AuthorizationMatrixTests` (CS0411), el compilador exige la conversión |
| Unused variable, import, function or class | 14 | **Real** | 5 imports en el frontend. `welcome` y `main-layout` reimplementaban `initials()` en línea: ahora usan la función compartida. 9 restos sin uso en `audit/e2e/e2e-walkthrough.mjs` y `ses0` en `endpoint-audit.mjs` |
| Useless conditional | 1 | Real (estilo) | `ui-check.mjs` usaba `(asignación, 0) \|\| …`: reescrito como bloque, con el mismo comportamiento |
| Superfluous trailing arguments | 1 | Falso positivo | `roleGuard` es un `CanMatchFn`: su tipo exige `segments`. Sin él, `tsc` da TS2554 |
| File data in outbound network request | 1 | Falso positivo | La prueba E2E consulta el Mailpit local con la dirección de su propio archivo de datos |
| Static field written by instance method | 1 | **Real** | `AuthAppService` guardaba un hash ficticio en un campo estático, calculado con el hasher de la primera instancia. Ahora usa el del propio `BCryptPasswordHasher` (`Lazy`, seguro entre hilos) mediante `User.NoPassword` |
| Generic catch clause | 4 | Diseño | Servicios en segundo plano: registran el error y siguen. Una excepción no capturada detendría el servicio, o la API entera |
| Missed opportunity to use Select/Where | 3 | Estilo, sin cambio | Bucles cortos y legibles. Cambiarlos no aporta corrección |
| String concatenation in loop | 1 | Falso positivo | `ColumnName` concatena 3 letras como máximo (16 384 columnas) |
| Complex condition | 1 | Sin cambio | Doble de pruebas que reproduce la condición de `fn_turns_attended` |

Los falsos positivos se dejan en el código tal cual. Si se descartan en GitHub, conviene hacerlo con el motivo de
esta tabla, no ocultándolos con supresiones en el código.

## Segunda revisión: commit `b1ce208`

La comprobación «CodeQL» del commit `b1ce208` dejó 28 alertas, ninguna alta. Quedan 5 de seguridad medias. Las demás son
las mismas notas de calidad ya clasificadas arriba.

| Alerta | Ubicación | Por qué seguía | Acción |
|---|---|---|---|
| Log entries created from user input | `AppExceptionHandler.cs` (2), `RateLimitPolicies.cs` (1) | CodeQL no reconoce `ToUriComponent()` como sanitizador, aunque la ruta ya salía codificada | `LogSanitizer.SingleLine` quita `\r` y `\n` justo antes de registrar el valor. CodeQL sí reconoce ese patrón (`String.Replace` de saltos de línea). `LogSanitizerTests` lo cubre |
| Log entries created from user input | `CorrelationId.cs` (1, dos orígenes: `X-Correlation-Id` y `X-Request-Id`) | La validación con `^[A-Za-z0-9._-]{1,64}$` no cuenta como barrera para CodeQL | El valor ya validado pasa además por `LogSanitizer.SingleLine` al entrar en el ámbito del log. El comportamiento no cambia |
| File data in outbound network request | `e2e/tests/06-account.spec.ts` | La dirección consultada en Mailpit se lee de `.run/world.json` | Antes de la petición se exige que la dirección tenga la forma de `newWorld()` (`^e2e[a-z]{4}\d{6}@e2e\.local$`); si no, la prueba falla con un error explícito |

No se añadieron supresiones ni se cambió la configuración de CodeQL. Los avisos de Dependency review (OpenSSF Scorecard
por debajo de 3 en dependencias transitivas de desarrollo) son advertencias, y el job terminó en verde.

## Otros fallos del PR

- **Backend, `ExpiredTokenCleanupTests`:** condición de carrera entre la prueba y el servicio de limpieza, que purga
  al arrancar. Reproducido y corregido (`expired-cleanup-fk-race.txt`). No afecta a producción: las filas rechazadas
  solo se insertan mientras un trabajo está en curso, y la purga solo borra trabajos terminados hace más de 90 días.
- **Dependency review, `Forbidden`:** no es un fallo del código ni del workflow (`contents: read` es el permiso que
  pide la acción en un repositorio público, y el PR no viene de un fork). La API del grafo de dependencias responde
  404 para este repositorio, incluido el SBOM. Lo esperable es que el **Dependency graph** esté desactivado en
  *Settings → Advanced Security*. Hay que activarlo en la configuración del repositorio.
- **Frontend, anotación «exit code 1»:** es el paso informativo `npm audit` (todas las dependencias,
  `continue-on-error`), por los 18 avisos de herramientas de desarrollo ya aceptados. El job termina en verde.
