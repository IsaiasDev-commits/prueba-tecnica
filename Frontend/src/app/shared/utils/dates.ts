import { environment } from '../../../environments/environment';

/**
 * Zona del negocio: la misma que `App:TimeZone` de la API (check:arch comprueba que coincidan). Los días de arqueos,
 * reportes y filtros son días de esta zona, no de la del equipo del usuario.
 */
export const BUSINESS_TIME_ZONE = environment.businessTimeZone;

/** Partes de calendario y hora (24 h) que tiene un instante en una zona. */
function partsIn(instant: Date, timeZone: string): Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number> {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(p => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') };
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** Fecha AAAA-MM-DD de un objeto Date según el reloj local. Solo para aritmética de calendario, no para saber «hoy». */
export function isoDate(d: Date): string {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

/** Día de negocio (AAAA-MM-DD) al que pertenece un instante, sea cual sea la zona del navegador. */
export function businessDate(instant: Date = new Date(), timeZone: string = BUSINESS_TIME_ZONE): string {
  const p = partsIn(instant, timeZone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

/** Hoy en la zona del negocio, AAAA-MM-DD (el formato de los filtros de la API y de los input date). */
export function today(): string {
  return businessDate();
}

/** Suma (o resta) días de calendario a una fecha AAAA-MM-DD. El resultado no depende de la zona del navegador. */
export function addDays(day: string, days: number): string {
  // Mediodía local: ningún cambio de horario cae a esa hora, así que la fecha local no se desplaza.
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

/** Fecha de negocio de hace `days` días. */
export function daysAgo(days: number): string {
  return addDays(today(), -days);
}

/** Instante en que empieza (00:00) un día de negocio. */
export function startOfBusinessDay(day: string, timeZone: string = BUSINESS_TIME_ZONE): Date {
  const [year, month, date] = day.split('-').map(Number);
  const wallClock = Date.UTC(year, month - 1, date);
  // Desfase de la zona en un instante: hora de pared en esa zona, leída como si fuera UTC, menos el instante.
  const offsetAt = (instant: number) => {
    const p = partsIn(new Date(instant), timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instant;
  };
  // Se corrige dos veces por si el desfase cambia entre la primera estimación y el resultado (horario de verano).
  let instant = wallClock - offsetAt(wallClock);
  instant = wallClock - offsetAt(instant);
  return new Date(instant);
}
