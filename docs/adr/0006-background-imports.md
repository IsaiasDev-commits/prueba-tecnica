# ADR 0006: Cargas masivas en segundo plano con cola persistente en SQL Server, y usuarios sin contraseña en el archivo

- **Estado:** aceptada (decisiones D-3 y D-4, aprobadas en la fase 1)
- **Fase:** 5 (hallazgos B1–B8)

## Contexto

La carga masiva se procesaba entera dentro de la petición HTTP:

- leía el archivo completo en memoria y truncaba en silencio a 5000 filas (B1);
- validaba con 1 o 2 consultas por fila (B3);
- calculaba un hash BCrypt por usuario, unos 105 ms por fila;
- guardaba todo con un único `SaveChanges` (B5).

Con 1000 usuarios la petición tardaba 105 s, cerca del `proxy_read_timeout` de 120 s de nginx. No había progreso, ni
reintentos, ni idempotencia, ni un reporte de errores descargable (B6). Además, el archivo de usuarios traía las
contraseñas en texto plano (B8). Las mediciones están en `docs/evidence/phase5/before.jsonl`.

## Decisión

1. **Recepción síncrona y mínima.** `POST /api/{users,clients}/bulk`:
   - comprueba tamaño (50 MB), firma del archivo, límites de descompresión y cabeceras;
   - guarda el archivo con un nombre aleatorio y calcula su SHA-256;
   - responde `202 Accepted` con `Location: /api/imports/{id}`.

   Un archivo que no se puede procesar se rechaza ahí, con 400 o 413, y no se guarda.
2. **Cola persistente en SQL Server (D-4).** La tabla `importjob` hace de cola:
   - N `BackgroundService` reclaman trabajos con `UPDLOCK, READPAST`, así que varias instancias se reparten la cola
     sin tomar el mismo trabajo;
   - un trabajo `Running` sin latido durante `StaleAfterSeconds` se considera abandonado y se vuelve a reclamar;
   - tras `MaxAttempts` intentos pasa a `Failed`.

   No se añade un broker: la cola tiene decenas de trabajos al día, no miles por segundo, y SQL Server ya está en el
   despliegue.
3. **Lotes transaccionales.** Cada lote (500 filas por defecto) confirma en una transacción las filas creadas, sus
   errores y el progreso del trabajo. Al reanudar, se salta lo confirmado y las claves de esas filas siguen
   contando para detectar duplicados dentro del archivo. Si hay un conflicto de unicidad concurrente, se repite el
   lote, que ahora verá la clave como existente, en lugar de descartar el archivo.
4. **Sin truncamiento.** Primero se cuentan las filas. Si superan `MaxRows` (100 000), el trabajo falla entero y no
   se crea nada.
5. **Una consulta de duplicados por lote** y por tipo de clave, no por fila.
6. **Idempotencia.** Un índice único filtrado `(usuario, tipo, sha256) WHERE status <> 'Failed'` hace que reenviar el
   mismo archivo devuelva el trabajo existente con 200. Un trabajo fallido sí se puede repetir.
7. **Usuarios sin contraseña en el archivo (D-3).**
   - Un archivo con una columna `password`, `contrasena` o `clave` se rechaza.
   - El usuario se crea con la marca `!`, que no es un hash BCrypt: el login responde 401. La verificación hace
     igualmente un BCrypt contra un hash ficticio, para que el tiempo de respuesta no revele qué cuentas aún no tienen
     contraseña. Es una garantía de diseño; no se ha medido.
   - Se registra una invitación. Un despachador en segundo plano genera el token en el momento del envío y guarda
     solo su hash, con caducidad de 72 h. Reutiliza el flujo de restablecimiento de contraseña.
   - Los envíos fallidos se reintentan con espera creciente de 1 min, 5 min, 30 min y 2 h.
   - La invitación se cancela si, mientras tanto, el usuario se elimina, se desactiva o ya tiene contraseña.
8. **Trazabilidad.**
   - Las filas creadas se auditan a nombre de quien subió el archivo, con la correlación `import-{id}`.
   - El trabajo registra `import.queued`, `import.completed` e `import.failed`.
   - Los errores por fila se consultan paginados o en CSV. El CSV neutraliza la inyección de fórmulas y lleva BOM
     para Excel.
9. **Lectura en streaming:** CSV línea a línea y XLSX con el lector SAX de Open XML, en lugar del DOM de ClosedXML.

## Alternativas descartadas

- **Hangfire o Quartz:** añaden su propio esquema y su panel para resolver lo que ya hacen una tabla y un
  `BackgroundService`.
- **RabbitMQ, Kafka o Azure Service Bus:** suman infraestructura sin una necesidad demostrada (restricción del
  proyecto). Además, el archivo tendría que vivir en almacenamiento compartido igualmente.
- **Mantener la carga síncrona sin el límite de 5000:** no resuelve el timeout del proxy ni el bloqueo del hilo de la
  petición.
- **Conservar la contraseña del archivo y cifrarla en reposo hasta procesarla:** el archivo seguiría llevando
  contraseñas en claro desde el equipo de quien lo prepara hasta el servidor, y la clave de cifrado sería un secreto
  más. La invitación evita que la contraseña exista fuera de la persona usuaria.

## Consecuencias

- **Contrato incompatible.**
  - Los endpoints de carga responden `202` con un `ImportJobDto`, en vez del `BulkResult` síncrono.
  - La plantilla de usuarios ya no tiene columna de contraseña.
  - Se adaptaron en los mismos cambios el frontend, Postman y los scripts de `audit/`.
- **Almacenamiento de archivos.**
  - Los archivos pendientes viven en `Imports:StoragePath`, un volumen `importdata` en Docker, y se borran al
    terminar el trabajo.
  - Varias instancias de la API necesitan un almacenamiento compartido para ese directorio. Hoy hay una sola
    instancia.
- **Correo.** La invitación depende del SMTP configurado. Si nunca llega, la persona usuaria puede usar «olvidé mi
  contraseña».
- **Usuarios pendientes.** Un usuario cargado por un gestor queda pendiente de aprobación, igual que en el alta
  individual. Recibe igualmente la invitación, pero no puede entrar hasta que se le apruebe.
