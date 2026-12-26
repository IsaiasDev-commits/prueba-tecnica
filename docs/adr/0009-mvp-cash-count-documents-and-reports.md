# ADR 0009: Arqueo de caja, documentos generados sin dependencias y reportes por streaming

- **Estado:** aceptada (dentro del alcance aprobado de la fase 8, sección 7 del plan)
- **Fase:** 8 (funcionalidades MVP)

## Contexto

La fase 8 añade seis funcionalidades:

- arqueo al cerrar la caja;
- resumen diario de ingresos;
- comprobante PDF;
- pantalla de auditoría;
- historial del cliente;
- exportación CSV/XLSX.

Cuatro de ellas obligan a decidir algo que afecta al modelo de datos, a las dependencias o al uso de memoria:

1. **No había vínculo entre un pago y la sesión de caja en la que se cobró.** El efectivo esperado de una sesión solo
   se podía estimar por cajero y franja horaria, y eso falla si el cajero tuvo dos sesiones el mismo día.
2. **Generar PDF y XLSX** requiere una biblioteca o escribir el formato. Las bibliotecas habituales (QuestPDF,
   iText, ClosedXML, EPPlus) tienen licencias comerciales por encima de cierto volumen o con copyleft, o traen
   dependencias nativas (SkiaSharp).
3. **Exportar rangos largos** con `ToListAsync` cargaría en memoria decenas de miles de filas por petición. La fase 6
   eliminó justo ese patrón en los listados.
4. **El historial del cliente** reúne seis orígenes (alta, contratos, cancelaciones, pagos, anulaciones y atenciones)
   que hay que mostrar paginados y ordenados por fecha.

## Decisión

1. **El pago guarda la sesión de caja** (`payments.cashsession_cashsessionid`, FK opcional).
   - `CashOperationGuard.LockAsync` ya bloqueaba la sesión del cajero antes de cobrar; ahora devuelve su id con
     `OUTPUT inserted.cashsessionid` en la misma sentencia, sin una consulta adicional.
   - La migración asocia los pagos existentes con la sesión del mismo cajero que cubría la fecha del pago
     (`CROSS APPLY … TOP 1`). Los que no encajan quedan sin sesión y se informan como «Sin caja asociada».
   - El cierre (`POST /api/cashes/{id}/close`) exige el efectivo contado. Con la sesión bloqueada, calcula el esperado
     (fondo inicial + pagos en efectivo no anulados de la sesión) y lo congela en la fila junto con lo declarado y la
     observación. La observación es obligatoria si hay diferencia.
   - Un cierre por logout, bloqueo o abandono no tiene arqueo (`Release`) y aparece como «Sin arqueo».
   - **Cambio incompatible:** el cierre sin cuerpo pasa a responder 400 (`feat!`, `9207cf0`). Postman, la auditoría
     de endpoints y los recorridos E2E se actualizaron en el mismo commit.
2. **PDF y XLSX escritos sin bibliotecas nuevas en tiempo de ejecución.**
   - `SimplePdf` (128 líneas) escribe PDF 1.4 con las fuentes estándar Helvetica y la codificación WinAnsi.
     Cubre el comprobante: una página A5 con texto, líneas y recuadros.
   - `XlsxTabularWriter` escribe SpreadsheetML mínimo con `XmlWriter` dentro de un `ZipArchive`: cadenas en línea y
     estilos fijos (moneda, fecha, encabezado).
   - La corrección no se da por supuesta. Las pruebas leen el PDF con PdfPig, y el XLSX con el SDK de OpenXML y su
     `OpenXmlValidator`. Ambos paquetes son solo de pruebas, salvo `DocumentFormat.OpenXml`, que ya usaba la
     importación.
3. **Exportación por streaming a un archivo temporal.**
   - Las filas se leen de SQL con `AsAsyncEnumerable` y se escriben fila a fila en un `FileStream` con
     `DeleteOnClose`, que se devuelve con `File(...)` y se borra al terminar la respuesta.
   - Escribir directamente en el cuerpo de la respuesta se descartó: `ZipArchive` escribe de forma síncrona y Kestrel
     lo prohíbe. Además, el archivo temporal permite enviar `Content-Length` y auditar el número de filas antes de
     responder.
   - Rango máximo de 93 días, validado en la API y en la interfaz.
   - El CSV va en UTF-8 con BOM y separador `;`, para Excel en español. El texto que empieza como una fórmula se
     neutraliza con un apóstrofo (CWE-1236).
4. **El historial es una sola consulta `UNION ALL`** (`Concat` en LINQ), proyectada a un DTO común, ordenada y
   paginada en SQL. No se crea una tabla de eventos: los datos ya existen y una tabla nueva tendría que mantenerse
   sincronizada. Las atenciones de contratación, pago, cambio de servicio y cancelación se omiten porque ya aparecen
   como contrato o pago.

Además:

- el comprobante y la exportación se auditan (`payment.receipt`, `report.export`);
- la pantalla de auditoría obtiene su catálogo de acciones de `AuditActions` por reflexión
  (`GET /api/audit/actions`), para que el filtro no se desfase del código.

## Alternativas descartadas

- **Calcular el esperado por cajero y horario, sin FK:** es ambiguo con sesiones consecutivas o reabiertas, y daría
  un arqueo que no se puede reproducir.
- **Recalcular el esperado al consultar** en lugar de congelarlo: una anulación posterior al cierre cambiaría un arqueo
  ya firmado. Una prueba de integración comprueba que no cambia.
- **QuestPDF:** su licencia comunitaria tiene un límite de facturación y depende de SkiaSharp (binarios nativos por
  plataforma) para una sola página de texto. Si en el futuro se necesitan gráficos, imágenes o fuentes TrueType, se
  volverá a evaluar.
- **ClosedXML** (MIT): mantiene el libro completo en memoria antes de guardarlo, que es justo lo que se quiere
  evitar en exportaciones largas.
- **Generar el XLSX en memoria con el SDK de OpenXML:** el DOM del SDK guarda la hoja completa; su escritor SAX
  necesitaría un flujo con posicionamiento, igual que la solución elegida.
- **Exportar desde el navegador** a partir de los listados paginados: obliga a pedir todas las páginas y deja la
  exportación sin auditar.

## Consecuencias

- `cashsession` tiene cuatro columnas nuevas y `payments` una FK con índice. Hay cuatro migraciones (arqueo, menús de
  resumen, exportación y auditoría), todas reversibles.
- El PDF solo admite caracteres de WinAnsi (español completo). Cualquier otro se sustituye por `?`, y una prueba lo
  fija.
- El CSV no conserva los ceros a la izquierda de una identificación si se abre con doble clic en Excel. El XLSX sí,
  porque la guarda como texto. La pantalla propone XLSX por defecto.
- Los procedimientos almacenados no se tocaron. Las migraciones antiguas vuelven a ejecutar
  `StoredProcedures.sql` actual, así que el script no puede depender de columnas nuevas: el fondo inicial se asigna
  desde C# (ver 9.13).
