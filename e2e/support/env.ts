import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Web (nginx con /api y /swagger), Mailpit y administrador sembrado del stack aislado (audit/final.env). */
export const WEB = (process.env.WEB ?? 'http://localhost:4700').replace(/\/$/, '');
export const MAILPIT = (process.env.MAILPIT ?? 'http://localhost:8030').replace(/\/$/, '');
export const ADMIN = { username: process.env.ADMIN_USER ?? 'admin2025', password: process.env.ADMIN_PASSWORD ?? 'Admin2025' };
/** Contraseña de los usuarios que crea el recorrido. */
export const PASS = 'Clave2025X';

/**
 * Zona del negocio (App:TimeZone de la API). Las fechas que calculan las pruebas son de esta zona. El runner de CI
 * está en UTC: entre las 19:00 y las 24:00 de Ecuador su fecha ya es la del día siguiente. El navegador emula esta zona
 * como lo tendrían sus usuarios, de modo que las horas mostradas coinciden. El frontend calcula el día de negocio sin
 * depender de la zona del navegador (shared/utils/dates.ts).
 */
export const BUSINESS_TZ = process.env.BUSINESS_TZ ?? 'America/Guayaquil';

/** Hoy en la zona del negocio, AAAA-MM-DD (independiente de la zona del proceso de Node). */
export const businessToday = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ }).format(new Date());

/**
 * El recorrido crea usuarios, bloquea cuentas y restablece contraseñas: nunca contra desarrollo (:4200) ni
 * demostración (:4300), salvo que se fuerce con ALLOW_SHARED_ENV=1.
 */
export function guardSharedEnvironment(): void {
  if (/:(4200|4300)(\/|$)/.test(WEB) && process.env.ALLOW_SHARED_ENV !== '1') {
    throw new Error(`${WEB} es un entorno compartido. Use un stack aislado (audit/final.env) o ALLOW_SHARED_ENV=1.`);
  }
}

/**
 * Datos que un proyecto deja al siguiente (ids y nombres únicos de esta ejecución). Se guardan en `.run/world.json`;
 * el sufijo `run` hace únicos los nombres para poder repetir el recorrido sobre la misma base.
 */
export interface World {
  run: string;
  manager: string; cashier1: string; cashier2: string; pending: string;
  cash: string; cashId?: number; service10: string; service50: string;
  clientIdent: string; clientId?: number; contractId?: number; paymentId?: number;
  turns?: string[];
}

const HERE = dirname(fileURLToPath(import.meta.url));
const FILE = join(HERE, '..', '.run', 'world.json');

export function newWorld(): World {
  const run = String(Date.now()).slice(-6);
  return {
    run, manager: `e2egest${run}`, cashier1: `e2ecaja${run}`, cashier2: `e2ecajb${run}`, pending: `e2epend${run}`,
    cash: `Caja E2E ${run}`, service10: `Fibra 10 E2E ${run}`, service50: `Fibra 50 E2E ${run}`, clientIdent: cedula(),
  };
}

export function loadWorld(): World {
  if (!existsSync(FILE)) throw new Error('No hay datos del proyecto anterior: ejecute la cadena completa (npx playwright test).');
  return JSON.parse(readFileSync(FILE, 'utf8')) as World;
}

export function saveWorld(world: World): void {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(world, null, 2));
}

export const email = (username: string): string => `${username}@e2e.local`;

/** Cédula ecuatoriana válida aleatoria (provincia 09, dígito verificador módulo 10). */
export function cedula(): string {
  const d = [0, 9, Math.floor(Math.random() * 6), ...Array.from({ length: 6 }, () => Math.floor(Math.random() * 10))];
  const sum = d.reduce((s, n, i) => { const v = i % 2 === 0 ? n * 2 : n; return s + (v > 9 ? v - 9 : v); }, 0);
  return d.join('') + ((10 - (sum % 10)) % 10);
}
