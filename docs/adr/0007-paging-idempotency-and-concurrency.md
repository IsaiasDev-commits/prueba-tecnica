# ADR 0007: Listados paginados en el servidor, pagos idempotentes y política ante interbloqueos

- **Estado:** aceptada (D-5 aprobada en la fase 1; el resto, dentro del alcance aprobado de la fase 6)
- **Fase:** 6 (hallazgos P1–P5 y C1–C5)

## Contexto

Medido sobre una base con unos dos años de operación (`docs/evidence/phase6/seed-volume.sql`: 100 000 clientes y
contratos, 300 000 pagos, 200 000 turnos, 150 000 atenciones, 2003 usuarios):

- los seis listados que crecen devolvían la tabla completa: de 31 a 80 MB por respuesta y p50 de 0,6 a 1,4 s;
- el dashboard descargaba todos los turnos y pagos (unos 157 MB) para dibujar dos gráficos;
- un doble clic o un reintento de red registraba el pago dos veces (C1);
- anular un pago no dejaba constancia de quién, cuándo ni por qué (C2);
- la concurrencia solo se verificaba con un script manual (C3).

## Decisión

1. **Contrato de paginación (D-5).**
   - `GET /api/{clients,users,turns,contracts,payments,attentions}` responden `{items, page, pageSize, totalCount}`.
   - `page` vale 1 por defecto. `pageSize` vale 20 y como máximo 100; fuera de rango, 400 `validation_failed`.
   - Orden estable con desempate por clave para que las páginas no se solapen.
   - Los listados acotados por naturaleza (cajas, catálogos, pendientes, cola de turnos) siguen siendo arreglos.
2. **Índices y búsqueda, solo donde la medición lo justificó.**
   - Índices por fecha (pagos, atenciones), `(turndate desc, turnid)` y `(lastname, name)`. Este último incluye
     `isdeleted` y `searchtext`.
   - Búsqueda de clientes:
     - con solo dígitos, prefijo de identificación (búsqueda por índice);
     - con texto, columna calculada persistida `UPPER(nombre apellido correo)` con intercalación `BIN2`. Mantiene la
       semántica de antes: no distingue mayúsculas pero sí tildes.
   - P3 (subconsultas de `CashDto`) y P4 (validación de sesión por petición) **no se cambiaron**: medidos en 1,4–1,6 ms.
3. **Dashboard:** `OperationIndicatorsDto.daily` agrega en el servidor los turnos y el monto por día local.
4. **Pagos idempotentes (C1).**
   - Cabecera opcional `Idempotency-Key`, única por cajero, y SHA-256 del contenido guardado con el pago.
   - Repetir la misma solicitud devuelve 200 con el pago original e `Idempotent-Replayed: true`.
   - La misma clave con otro contenido devuelve 409 `idempotency_key_reused`.
   - Se comprueba en tres puntos:
     - antes de la operación, para que un reintento llegue aunque el turno ya se haya finalizado;
     - dentro del bloqueo de la caja, que serializa los pagos del cajero;
     - en un índice único filtrado `(idempotencykey, usercashierid)`, como última barrera.
   - El frontend asocia la clave al contenido del cobro.
5. **Anulación con motivo (C2).**
   - `POST /api/payments/{id}/void {reason}`, solo administradores. Registra `voidedat`, `voidedby` y `voidreason`.
   - El pago queda como borrado lógico, así que sale de listados e indicadores. Se consulta con `includeVoided=true`.
   - **Se elimina `DELETE /api/payments/{id}`** porque anulaba sin motivo.
6. **Interbloqueos (C4): sin reintento automático en el servidor.**
   - Rehacer una petición que valida antes de escribir y abre su propia transacción no es seguro en general.
   - `EnableRetryOnFailure` rechaza las transacciones explícitas de `CashOperationGuard`.
   - Si SQL Server elige una víctima (1205), ya revirtió la transacción completa. La API responde 503
     `transient_failure` con `Retry-After: 1`, y el cliente reintenta donde es seguro: lecturas y pagos con clave.
7. **Aislamiento (C5).**
   - Las bases creadas por las migraciones tienen `READ_COMMITTED_SNAPSHOT ON`, porque el `CREATE DATABASE` de EF lo
     activa salvo en Azure SQL, que ya lo trae por defecto. Lo verifica una prueba.
   - La corrección no depende de RCSI: descansa en bloqueos explícitos, `rowversion` e índices únicos.
   - Una base creada a mano sin RCSI sigue siendo correcta, pero los lectores esperarían a los escritores.

## Consecuencias

- **Cambio incompatible:** los seis listados y la anulación de pagos. Frontend, Postman y
  `audit/endpoint-audit.mjs` se adaptaron en los mismos cambios.
- **Mediciones** (`docs/evidence/phase6/k6/compare.txt`): los listados completos pasan de 0,6–1,4 s a 9–17 ms. La
  búsqueda por nombre pasa de 262 a 27,5 ms y el dashboard de 1010 a 109 ms.
- **Carga de escritura concurrente** (`write-mix-*.json`): unos 5 250 ciclos completos de caja con 6 y 12 cajeros y
  lectores simultáneos. Sin interbloqueos y sin respuestas 5xx.
- **Concurrencia en CI:** los escenarios del script manual corren ahora en xUnit sobre SQL Server real
  (`ConcurrencyTests`). Se suman la idempotencia (`PaymentIdempotencyTests`) y un interbloqueo real (`DeadlockTests`).
- **Límite conocido:** un cliente que no envíe `Idempotency-Key` sigue pudiendo duplicar un pago; la clave es
  opcional por compatibilidad. El frontend siempre la envía.
