let sequence = 0;

/** Identificador único en la página, para enlazar etiquetas y controles (for/id, aria-labelledby). */
export function uniqueId(prefix: string): string {
  return `${prefix}${++sequence}`;
}
