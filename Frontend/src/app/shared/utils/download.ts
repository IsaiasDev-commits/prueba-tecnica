/** Descarga un Blob recibido de la API con el nombre indicado (CSV de errores, comprobantes, reportes). */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Nombre del comprobante: el mismo que propone la API (comprobante-000123.pdf). */
export function receiptFileName(paymentId: number): string {
  return `comprobante-${String(paymentId).padStart(6, '0')}.pdf`;
}
