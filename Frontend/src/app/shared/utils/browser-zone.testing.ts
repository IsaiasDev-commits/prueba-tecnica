/**
 * Zona horaria simulada del navegador en las pruebas. Vitest corre en Node, que aplica un cambio de `process.env.TZ`
 * en tiempo de ejecución (también en Windows), así que `new Date(...)` y `getTimezoneOffset()` pasan a esa zona.
 */
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const original = env['TZ'];

export function setBrowserZone(zone: string): void {
  env['TZ'] = zone;
}

export function restoreBrowserZone(): void {
  if (original === undefined) delete env['TZ'];
  else env['TZ'] = original;
}
