# ADR 0005: Errores en Problem Details con código estable e id de correlación

- **Estado:** aceptada
- **Fase:** 4 (hallazgos S8 y de errores y observabilidad)

## Contexto

Los errores eran `{ message, errors? }`, construidos por un middleware propio con un `switch`. El frontend enviaba
`X-Request-Id`, pero el backend lo ignoraba, así que un error 500 no se podía localizar en los logs.

## Decisión

- **Formato:** RFC 9457 (`application/problem+json`) mediante `AddProblemDetails` e `IExceptionHandler`. La tabla de
  correspondencia excepción → estado y código está en `AppExceptionHandler`.
- **Campos añadidos:** `code`, estable y en minúsculas (`validation_failed`, `conflict`, `unauthorized`…), y
  `correlationId`.
- **Id de correlación:** se toma de `X-Correlation-Id` o `X-Request-Id` si tiene un formato seguro y, si no, se
  genera. Se devuelve en la cabecera, también en las respuestas de error, y se añade al ámbito de los logs, que son
  JSON fuera de Development.
- **Sin filtraciones:** la traza ni el mensaje interno de una excepción inesperada llegan nunca al cliente
  (`ErrorContractTests`).

## Consecuencias

- **Cambio incompatible:** el mensaje está en `detail` en lugar de `message`. El frontend, Postman y los scripts de
  auditoría se adaptaron en el mismo commit (`5f70fd2`).
- Los errores 5xx muestran al usuario la referencia (`correlationId`) para soporte.
