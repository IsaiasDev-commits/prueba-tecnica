# Rendimiento

Este documento reúne las mediciones de InternetCash 2.0: qué se midió, cómo, los resultados antes y después, y sus
límites. Solo recoge optimizaciones medidas. Si un cambio no se midió, lo dice expresamente.

Detalle y datos crudos:

- **Listados, dashboard y escritura concurrente (fase 6):** `docs/REFACTOR_PLAN.md` §9.9 y
  [`docs/evidence/phase6/`](evidence/phase6/) (k6: `before.json`, `after.json`, `compare.txt`, `write-mix-*.json`).
- **Cargas masivas (fase 5):** [`docs/BULK_IMPORTS.md`](BULK_IMPORTS.md#mediciones) y
  [`docs/evidence/phase5/`](evidence/phase5/) (`before.jsonl`, `after.jsonl`).
- **Decisiones:** [ADR 0006](adr/0006-background-imports.md) (cargas en segundo plano) y
  [ADR 0007](adr/0007-paging-idempotency-and-concurrency.md) (paginación, idempotencia y concurrencia).

## Metodología

| Aspecto | Listados y escritura (fase 6) | Cargas masivas (fase 5) |
|---|---|---|
| Datos | `seed-volume.sql`: 100 000 clientes y contratos, 300 000 pagos, 200 000 turnos, 150 000 atenciones, 2003 usuarios | Archivos sintéticos de `bench/gen.py` (2 % de correos inválidos, 1 % de filas repetidas), los mismos antes y después |
| API | Contenedor limitado a 2 CPU y 1 GB, perfil Production, sin nginx | Release en `aspnet:10.0.16`, sin nginx |
| Herramienta | k6 en contenedor: 4 usuarios virtuales durante 15 s por endpoint; p50 y p95 | `bench/bench.py`: tiempo desde el envío hasta que el trabajo termina; memoria `anon` del cgroup cada 0,2 s |
| Comparación | La misma base restaurada antes y después de cada cambio | El mismo proceso y los mismos archivos |

La regla fue medir antes de optimizar. Por ejemplo, `GET /api/cashes` y `GET /api/auth/me` medían 1,4–1,6 ms y no se
tocaron (P3 y P4 del plan).

## Lecturas: listados y dashboard

p50 con 4 usuarios virtuales:

| Endpoint | Antes | Después | Tamaño de la respuesta | Causa principal |
|---|---|---|---|---|
| `GET /api/clients` | 629 ms | 9,4 ms | 31,5 MB → 6 KB | Paginación en el servidor (D-5) |
| `GET /api/clients?search=Mora` | 262 ms | 27,5 ms | 1,6 MB → 6 KB | Columna persistida `searchtext` + índice de cobertura |
| `GET /api/contracts` | 905 ms | 9,0 ms | 46,5 MB → 9 KB | Paginación |
| `GET /api/payments` | 1368 ms (p95 6,6 s) | 17,2 ms | 80 MB → 6 KB | Paginación |
| `GET /api/attentions` | 938 ms | 12,2 ms | 52 MB → 7 KB | Paginación |
| `GET /api/turns` | 1271 ms | 15,1 ms | 77,5 MB → 8 KB | Paginación + índice `turndate DESC, turnid` |
| `GET /api/dashboard/operations` | 1010 ms | 109 ms | Igual | Consultas agrupadas en lugar de subconsultas por fila; serie diaria agregada en SQL |

El orden de los cambios importó. La medición intermedia `paged-noindex.json` lo muestra:

1. Paginar sin índices **empeoró** la búsqueda por nombre de 262 a 475 ms, porque el total y el orden recorrían la
   tabla entera.
2. La columna de búsqueda la bajó a 108 ms.
3. El plan de ejecución mostraba una búsqueda de clave por fila. El índice de cobertura `IX_client_lastname_name`,
   que incluye `searchtext`, la dejó en 27,5 ms (61 → 8 ms medidos en SQL).

```mermaid
xychart-beta
    title "GET /api/clients?search=Mora (p50, ms)"
    x-axis ["v1", "Paginado sin índice", "+ searchtext", "+ índice de cobertura"]
    y-axis "ms" 0 --> 500
    bar [262, 475, 108, 27.5]
```

## Escrituras concurrentes

| Escenario | Resultado |
|---|---|
| Ciclo de caja completo (llamar turno, cobrar, finalizar) con 6 y 12 cajeros simultáneos, unos 5 250 ciclos | 0 interbloqueos (sesión `system_health`), 0 respuestas 5xx |
| Ciclo de caja con 6 → 12 cajeros | p50 de 184 a 484 ms. La API satura sus 2 CPU; no son esperas de bloqueo |
| 8 envíos simultáneos de un pago con la misma `Idempotency-Key` | Un solo pago (`PaymentIdempotencyTests`) |

Las reglas de concurrencia se comprueban en CI con SQL Server real (`ConcurrencyTests`, `DeadlockTests`,
`PaymentIdempotencyTests`) y sobre el stack desplegado (`Backend/tests/concurrency/concurrency-check.mjs`, 14
verificaciones). El detalle está en [`TESTING.md`](TESTING.md).

## Cargas masivas

| Carga | v1 (síncrona) | v2 (segundo plano) |
|---|---|---|
| Usuarios CSV 1 000 | 105,3 s | 1,09 s |
| Usuarios CSV 5 000 | 523,2 s (superaría el timeout de 120 s de nginx) | 2,07 s |
| Clientes CSV 10 000 | 2,49 s, pero **solo 5 000 filas leídas** | 2,60 s, 10 000 filas |
| Clientes CSV 100 000 (15,9 MB) | Rechazado (límite de 5 MB) | 21,5 s |
| Clientes XLSX 30 000 | Truncado a 5 000; memoria +70,8 MB | 5,12 s; memoria +0,4 MB |

La respuesta HTTP de v2 tarda entre 0,04 y 0,2 s con cualquier tamaño de archivo. La mejora en usuarios se explica
casi entera por no calcular BCrypt por fila (unos 105 ms cada uno): con D-3, cada usuario fija su contraseña al
aceptar la invitación. La de memoria en XLSX se explica por el lector SAX en streaming. La tabla completa está en
[`BULK_IMPORTS.md`](BULK_IMPORTS.md#mediciones).

## CSP y CSS crítico

La CSP de la fase 12 (`script-src 'self'`, ver [`SECURITY.md`](SECURITY.md#transporte-y-cabeceras)) obligó a desactivar
`inlineCritical` en el build de producción. Esa opción inserta el CSS crítico en `index.html` y carga el resto con un
`onload` en línea, que la CSP bloquea. Se midió el coste en `/auth/login` contra el stack `icash-e2e`, con Lighthouse
(solo rendimiento), 5 ejecuciones por perfil y la mediana (`audit/a11y/lh-perf.mjs`; datos en
[`evidence/phase12/`](evidence/phase12/)):

| Perfil | Métrica | Con `inlineCritical`, sin CSP | Sin `inlineCritical`, con CSP |
|---|---|---|---|
| Red lenta (4G lento simulado, CPU ×4) | Puntuación | 58 | 57 |
| | FCP | 3550 ms | 5328 ms |
| | LCP | 5599 ms | 5553 ms |
| Escritorio | Puntuación | 98 | 97 |
| | FCP | 748 ms | 1010 ms |
| | LCP | 1055 ms | 1057 ms |

La primera pintura llega más tarde (+1,8 s en red lenta, +262 ms en escritorio) porque el navegador espera la hoja de
estilos. El LCP, que marca cuándo el formulario es visible, no cambia, y TBT y CLS siguen en 0. Se aceptó el coste: es
una aplicación interna de caja, usada sobre todo en escritorio, y la CSP impide ejecutar scripts inyectados con la
sesión del usuario.

## Qué se cambió sin medir

Se declaran para no atribuirles mejoras que no están demostradas:

- **`AsNoTracking` y proyecciones a DTO** en las consultas de lectura. Forman parte de los cambios de la fase 6, pero
  su efecto no se aisló del de la paginación.
- **Frontend:** el bundle inicial bajó un 12 % (medido con el build de la fase 7). No se midió el tiempo de carga en
  el navegador.
- **Imágenes endurecidas y sistema de archivos de solo lectura (fase 10):** no se midió su efecto en el rendimiento.
  El runner completo sí comprobó que el comportamiento no cambia.

## Limitaciones

- **Repeticiones y entorno:** una repetición por escenario, en un solo equipo (Windows 11 con Docker Desktop), con
  SQL Server en la misma máquina. Las cifras sirven para comparar órdenes de magnitud, no diferencias de pocos puntos
  porcentuales.
- **Sin nginx ni red real:** no se midió detrás de nginx ni de un proxy TLS, ni con latencia de red hacia la base de
  datos.
- **Auditoría por fila:** su coste en las cargas masivas no se aisló. 100 000 clientes con auditoría tardan 21,5 s.
- **Fila no comparable:** en la medición final, `turns_today_cashier` devolvió una página vacía, porque la base se
  restauró días después de sembrarla. Esa fila de `compare.txt` no es comparable.
- **Una sola instancia:** no hay pruebas con varias réplicas de la API. Los límites de peticiones y las colas en
  memoria están pensados para una sola instancia (ver [`DEPLOYMENT.md`](DEPLOYMENT.md#limitaciones)).
