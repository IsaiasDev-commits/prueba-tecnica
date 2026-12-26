import { restoreBrowserZone, setBrowserZone } from './browser-zone.testing';
import { BUSINESS_TIME_ZONE, addDays, businessDate, daysAgo, startOfBusinessDay, today } from './dates';

/**
 * Fecha de negocio frente a la zona del navegador. La zona simulada del navegador cambia en cada caso
 * (browser-zone.testing.ts) y el reloj está fijado, así que el resultado no depende de la hora ni de la zona del equipo
 * que ejecuta las pruebas.
 */
const ECUADOR = 'America/Guayaquil';
const ARGENTINA = 'America/Argentina/Buenos_Aires';
const BROWSER_ZONES = ['UTC', ARGENTINA, ECUADOR];

/** 04:55 UTC del 26 de diciembre: hora de la ejecución de CI que falló. En Ecuador son las 23:55 del 25. */
const CI_RUN = new Date('2026-12-26T04:55:00Z');

describe('fecha de negocio', () => {
  const inBrowserZone = setBrowserZone;

  afterEach(() => {
    vi.useRealTimers();
    restoreBrowserZone();
  });

  it('la zona del negocio es la de Ecuador', () => {
    expect(BUSINESS_TIME_ZONE).toBe(ECUADOR);
  });

  it('las 04:55 UTC todavía son el día anterior en Ecuador', () => {
    expect(businessDate(CI_RUN, ECUADOR)).toBe('2026-12-25');
    expect(businessDate(CI_RUN)).toBe('2026-12-25');
    // En UTC y en Argentina (UTC−3, 01:55) ya es el día siguiente.
    expect(businessDate(CI_RUN, 'UTC')).toBe('2026-12-26');
    expect(businessDate(CI_RUN, ARGENTINA)).toBe('2026-12-26');
  });

  it('el día de negocio cambia exactamente a las 05:00 UTC', () => {
    expect(businessDate(new Date('2026-12-26T04:59:59.999Z'))).toBe('2026-12-25');
    expect(businessDate(new Date('2026-12-26T05:00:00Z'))).toBe('2026-12-26');
    // Y en Argentina a las 03:00 UTC.
    expect(businessDate(new Date('2026-12-26T02:59:59.999Z'), ARGENTINA)).toBe('2026-12-25');
    expect(businessDate(new Date('2026-12-26T03:00:00Z'), ARGENTINA)).toBe('2026-12-26');
  });

  it.each(BROWSER_ZONES)('today() con el navegador en %s da el día de Ecuador', zone => {
    inBrowserZone(zone);
    vi.useFakeTimers();
    vi.setSystemTime(CI_RUN);
    expect(today()).toBe('2026-12-25');
    expect(daysAgo(6)).toBe('2026-12-19');
    expect(daysAgo(30)).toBe('2026-11-25');

    vi.setSystemTime(new Date('2026-12-26T05:00:00Z'));
    expect(today()).toBe('2026-12-26');
  });

  it.each(BROWSER_ZONES)('el cambio de año también sigue a Ecuador con el navegador en %s', zone => {
    inBrowserZone(zone);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T04:30:00Z'));
    expect(today()).toBe('2026-12-31');
    vi.setSystemTime(new Date('2027-01-01T05:30:00Z'));
    expect(today()).toBe('2027-01-01');
  });

  it.each(BROWSER_ZONES)('addDays es aritmética de calendario con el navegador en %s', zone => {
    inBrowserZone(zone);
    expect(addDays('2026-12-25', 1)).toBe('2026-12-26');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-25', 0)).toBe('2026-12-25');
  });

  it.each(BROWSER_ZONES)('el día de negocio empieza a las 05:00 UTC con el navegador en %s', zone => {
    inBrowserZone(zone);
    expect(startOfBusinessDay('2026-12-25').toISOString()).toBe('2026-12-25T05:00:00.000Z');
    expect(startOfBusinessDay('2027-01-01').toISOString()).toBe('2027-01-01T05:00:00.000Z');
    expect(startOfBusinessDay('2026-12-25', ARGENTINA).toISOString()).toBe('2026-12-25T03:00:00.000Z');
    expect(startOfBusinessDay('2026-12-25', 'UTC').toISOString()).toBe('2026-12-25T00:00:00.000Z');
  });

  it('startOfBusinessDay respeta los cambios de horario de verano', () => {
    // Nueva York pasa a UTC−4 el 8 de marzo de 2026 a las 02:00: la medianoche de ese día todavía es UTC−5.
    expect(startOfBusinessDay('2026-03-08', 'America/New_York').toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(startOfBusinessDay('2026-03-09', 'America/New_York').toISOString()).toBe('2026-03-09T04:00:00.000Z');
  });
});
