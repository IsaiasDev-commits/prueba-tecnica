# Cargas masivas

Las cargas de usuarios (gestores y cajeros) y de clientes se procesan en segundo plano. La decisión y sus
alternativas están en [ADR 0006](adr/0006-background-imports.md); este documento describe el uso, los límites, la
operación y las mediciones.

## Uso

1. **Subir el archivo.** `POST /api/users/bulk` (administrador o gestor) o `POST /api/clients/bulk` (cajero), en
   `multipart/form-data` con el campo `file` (`.csv` o `.xlsx`). La respuesta es:
   - `202 Accepted` con el trabajo y `Location: /api/imports/{id}`;
   - `200 OK` con el trabajo existente si ese mismo archivo (mismo SHA-256) ya se había cargado y no falló.
2. **Consultar el progreso:** `GET /api/imports/{id}`. El campo `status` pasa por `Queued`, `Running` y termina en
   `Completed` o `Failed`; `totalRows`, `processedRows`, `createdRows` y `failedRows` indican el avance, y
   `failureReason` explica un fallo.
3. **Revisar los errores por fila:**
   - `GET /api/imports/{id}/errors?page=1&pageSize=50` devuelve una página `{items, page, pageSize, totalCount}`
     (máximo 100 por página);
   - `GET /api/imports/{id}/errors.csv` devuelve todos los errores, con separador `;`, UTF-8 con BOM y cabecera
     `fila;error`.
4. **Listar las cargas:** `GET /api/imports?kind=users|clients`. Cada usuario ve sus cargas; el administrador ve
   todas.

La pantalla de carga hace esto automáticamente:

- consulta el progreso cada segundo;
- al terminar, muestra el resumen y la primera página de errores;
- permite descargar el CSV de errores.

### Columnas

Los nombres de columna no distinguen mayúsculas ni tildes, y aceptan su forma en inglés o en español.

| Carga | Columnas obligatorias |
|---|---|
| Usuarios | `username`/`usuario`, `fullname`/`nombre`, `email`/`correo`, `rol` (`GESTOR`, `CAJERO` o su id) |
| Clientes | `name`/`nombres`, `lastname`/`apellidos`, `identification`/`identificacion`, `email`/`correo`, `phonenumber`/`telefono`, `address`/`direccion`, `referenceaddress`/`referencia` |

**Sin contraseñas (D-3).**

- Un archivo de usuarios con una columna `password`, `contrasena` o `clave` se rechaza con 400 antes de guardarse.
- Cada usuario creado recibe un correo con un enlace para establecer su contraseña. El enlace caduca a las 72 h;
  después puede usar «olvidé mi contraseña».
- Mientras no la establezca, no puede iniciar sesión.
- Un usuario cargado por un gestor queda pendiente de aprobación, igual que en el alta individual.

## Límites y validaciones

| Límite | Valor | Respuesta |
|---|---|---|
| Tamaño | 50 MB (`BulkFile.MaxSizeBytes`); nginx admite 51 MB solo en las dos rutas de carga | `413` con `code: payload_too_large` y el límite en el mensaje |
| Filas | 100 000 (`Imports:MaxRows`) | El trabajo falla entero y no crea ninguna fila. Ya no hay truncamiento silencioso (B1) |
| Formato | Extensión y firma (`PK` para .xlsx; .csv sin bytes nulos ni firma ZIP) | `400` al subir |
| XLSX comprimido | Relación de compresión 200, 512 MB descomprimidos, 10 000 entradas | `400` al subir |
| Cabeceras | Las obligatorias deben estar y las prohibidas no | `400` al subir; el archivo no se guarda |
| Frecuencia | 5 cargas por minuto por usuario (`RateLimits:BulkUpload`) | `429` con `Retry-After` |

Cada fila se valida con las mismas reglas que el alta individual (`ClientValidation` y `NewUserValidation`). Los
duplicados se detectan:

- **dentro del archivo:** identificación, nombre de usuario y correo;
- **contra la base de datos:** con una consulta por lote.

## Funcionamiento

```
POST /bulk ──► validar y guardar el archivo ──► importjob (Queued) ──► 202
                                                    │
     ImportJobProcessor (N workers) ◄── reclama con UPDLOCK, READPAST
                                                    │
     contar filas ─► > MaxRows: Failed, sin crear nada
                     │
     por lote (BatchSize filas), en una transacción:
       validar ─► una consulta de duplicados ─► insertar filas, errores y progreso
                     │
     Completed / Failed ─► auditoría import.* ─► borrar el archivo
```

- **Reanudación.** Si la API se detiene o un lote falla por un error transitorio, el trabajo se retoma desde el último
  lote confirmado: nada se crea dos veces.
  - Un trabajo `Running` sin latido durante `StaleAfterSeconds` (120 s) se vuelve a reclamar.
  - Tras `MaxAttempts` (3) intentos falla con un mensaje genérico; el detalle queda en el log con el id del trabajo.
- **Concurrencia.** Si otra carga u otro usuario crea la misma clave entre la consulta y el INSERT, se repite el lote,
  que ahora la verá como duplicada. Las demás filas válidas no se pierden (B5).
- **Auditoría.**
  - Cada fila creada genera su registro `create`, a nombre de quien subió el archivo y con
    `correlationId = import-{id}`.
  - El trabajo registra `import.queued`, `import.completed` e `import.failed`.
- **Retención.** `ExpiredTokenCleanupService` borra cada hora los trabajos `Completed`/`Failed` terminados hace más
  de `RetentionDays`, junto con sus filas rechazadas, en una transacción. Después de ese borrado se puede volver a
  subir el mismo archivo.
- **Invitaciones.** El `InvitationDispatcher` toma hasta 20 invitaciones por vez y genera el token al enviar (solo se
  guarda su hash). Reintenta con esperas de 1 min, 5 min, 30 min y 2 h, hasta `InvitationMaxAttempts` (5).

### Configuración (`Imports`)

| Clave | Por defecto | Uso |
|---|---|---|
| `StoragePath` | `%TEMP%/internetcash-imports` (Docker: `/app/imports` en el volumen `importdata`) | Archivos pendientes de procesar |
| `MaxRows` | 100000 | Filas por archivo |
| `BatchSize` | 500 | Filas por transacción |
| `Workers` | 2 | Trabajos simultáneos por instancia |
| `StaleAfterSeconds` | 120 | Tiempo sin latido para considerar abandonado un trabajo |
| `MaxAttempts` | 3 | Intentos por trabajo |
| `InvitationHours` | 72 | Vigencia del enlace de invitación |
| `InvitationMaxAttempts` | 5 | Envíos por invitación |
| `RetentionDays` | 90 | Días que se conservan los trabajos terminados y sus filas rechazadas; `0` = sin límite (fase 10) |

## Mediciones

**Entorno**

- API publicada en Release, en un contenedor `aspnet:10.0.16`.
- SQL Server 2022 en contenedor, en el mismo equipo (Windows 11, Docker Desktop).
- Sin nginx de por medio y con la máquina sin otras cargas.
- Los mismos archivos sintéticos antes y después (`bench/gen.py`): 2 % de correos inválidos y 1 % de filas repetidas.
- Script: `bench/bench.py`. Datos crudos: `evidence/phase5/before.jsonl` y `after.jsonl`.

**Qué se mide**

- **Tiempo:** en v1, la duración de la petición; en v2, desde el envío hasta que el trabajo termina. El sondeo cada
  0,5 s añade hasta 0,5 s.
- **Memoria:** memoria anónima del contenedor (`anon` del cgroup), muestreada cada 0,2 s.

| Carga | v1 (síncrona) | v2 (segundo plano) |
|---|---|---|
| Clientes CSV 100 | 0,22 s · 97 creados | 0,66 s · 97 creados (latencia de cola y sondeo) |
| Clientes CSV 1 000 | 0,88 s | 0,59 s |
| Clientes CSV 5 000 | 3,46 s | 1,58 s |
| Clientes CSV 10 000 | 2,49 s · **5 000 filas leídas, 5 000 ignoradas sin aviso** | 2,60 s · 10 000 filas |
| Clientes CSV 50 000 (7,9 MB) | `400 validation_failed`, mensaje genérico (límite de 5 MB) | 9,7 s · 48 500 creados |
| Clientes CSV 100 000 (15,9 MB) | `400 validation_failed` | 21,5 s · 97 000 creados |
| Clientes XLSX 10 000 | 3,06 s · truncado a 5 000 | 2,58 s · 10 000 filas |
| Clientes XLSX 30 000 | 3,31 s · truncado a 5 000 · memoria +70,8 MB (pico 252 MB) | 5,12 s · 30 000 filas · memoria +0,4 MB (pico 138 MB) |
| Clientes XLSX 100 000 | — (truncaría a 5 000) | 20,8 s · memoria +8 MB (pico 146 MB) |
| Usuarios CSV 100 | 10,6 s | 0,57 s |
| Usuarios CSV 1 000 | 105,3 s (cerca del timeout de 120 s de nginx) | 1,09 s |
| Usuarios CSV 5 000 | 523,2 s (8,7 min; detrás de nginx superaría el timeout de 120 s) | 2,07 s |
| Usuarios CSV 50 000 | — | 16,8 s |
| 3 cargas simultáneas de 10 000 clientes | — | 2,6 s, 2,6 s y 4,1 s (con 2 workers, la tercera espera turno) |

La respuesta HTTP de v2 tarda entre 0,04 y 0,2 s con cualquier tamaño de archivo.

**Lectura de los resultados**

- **Usuarios.** La mejora viene sobre todo de no calcular BCrypt por fila (unos 105 ms cada uno): las contraseñas ya
  no forman parte de la carga. Cada usuario establece la suya al recibir la invitación y paga ese coste una sola vez,
  fuera del lote.
- **Clientes hasta 10 000 filas.**
  - v2 es igual o más rápida aunque procesa el archivo completo.
  - Con 100 filas es más lenta en tiempo total, por la cola y el sondeo, pero la petición responde en 0,14 s.
- **Memoria.**
  - Cada serie se midió sobre un mismo proceso, cuyo recolector no devuelve memoria al sistema, así que los picos
    absolutos se acumulan. La columna «+MB» (pico menos valor previo) es la comparación útil.
  - El lector en streaming (sin el DOM de ClosedXML) explica la diferencia en XLSX.
- **Errores atribuibles al generador de datos.** En v2, «Clientes XLSX 30 000» terminó con 19 400 creados y 10 600
  errores, en lugar de 29 100 y 900. El prefijo aleatorio de `gen.py` (900 valores posibles) coincidió con el de
  una carga anterior de 10 000 filas:
  - las 9 700 identificaciones válidas de esas filas ya existían y se rechazaron como duplicadas;
  - 300 + 600 son los errores propios del archivo.

  Es un efecto del generador, no del motor: el motor rechazó correctamente los duplicados. El tiempo medido incluye
  esa validación.

**Limitaciones de la medición**

- Un solo equipo y una repetición por tamaño: sirve para ver órdenes de magnitud, no diferencias de pocos puntos
  porcentuales.
- No se midió detrás de nginx ni con SQL Server en otra máquina.
- **Auditoría por fila:** su coste no se aisló. 100 000 clientes con su auditoría tardan 21,5 s, unas 4 700 filas por
  segundo, y se mantiene el registro por fila.
- **Invitaciones:** en las mediciones el SMTP no estaba disponible, así que los envíos fallaban y se reprogramaban
  en segundo plano. Su coste no está en los tiempos de la carga, que no espera a los correos.
