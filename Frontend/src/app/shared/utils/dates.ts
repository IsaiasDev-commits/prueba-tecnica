/** Fecha local del navegador en formato AAAA-MM-DD (el que esperan los filtros de la API y los input date). */
export function isoDate(d: Date): string {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

/** Hoy, en hora local, como AAAA-MM-DD. */
export function today(): string {
  return isoDate(new Date());
}
