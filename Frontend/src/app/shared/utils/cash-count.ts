import { CashSessionStatus } from '../../core/models/models';

/** Etiqueta y tono (clase `status-*`) de cada situación del arqueo. */
export const CASH_COUNT_STATUS: Record<CashSessionStatus, { label: string; tone: string }> = {
  open: { label: 'Abierta', tone: 'status-info' },
  balanced: { label: 'Cuadrada', tone: 'status-success' },
  difference: { label: 'Con diferencia', tone: 'status-danger' },
  uncounted: { label: 'Sin arqueo', tone: 'status-warning' },
};

/** Diferencia del arqueo en centavos exactos (evita 0.30000000000000004 al restar importes). */
export function countDifference(declared: number, expected: number): number {
  return Math.round((declared - expected) * 100) / 100;
}

/** «Faltante», «Sobrante» o «Cuadra», para leer la diferencia sin depender del signo ni del color. */
export function differenceKind(difference: number): 'Faltante' | 'Sobrante' | 'Cuadra' {
  return difference < 0 ? 'Faltante' : difference > 0 ? 'Sobrante' : 'Cuadra';
}
