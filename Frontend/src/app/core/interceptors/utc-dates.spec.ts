import { markUtcDates } from './utc-dates';

describe('markUtcDates (fechas UTC de la API)', () => {
  it('marca como UTC las fechas con hora sin zona', () => {
    expect(markUtcDates('2026-12-04T02:59:00')).toBe('2026-12-04T02:59:00Z');
    expect(markUtcDates('2026-12-04T02:59:00.1234567')).toBe('2026-12-04T02:59:00.1234567Z');
  });

  it('no modifica fechas sin hora, con zona ni textos comunes', () => {
    expect(markUtcDates('2026-12-03')).toBe('2026-12-03');
    expect(markUtcDates('2026-12-04T02:59:00Z')).toBe('2026-12-04T02:59:00Z');
    expect(markUtcDates('2026-12-04T02:59:00-05:00')).toBe('2026-12-04T02:59:00-05:00');
    expect(markUtcDates('Caja 01')).toBe('Caja 01');
  });

  it('recorre objetos y listas anidadas sin alterar otros tipos', () => {
    const result = markUtcDates({ id: 5, ok: true, items: [{ paymentDate: '2026-12-04T02:59:00', amount: 30 }], turnDate: '2026-12-03', none: null });
    expect(result).toEqual({ id: 5, ok: true, items: [{ paymentDate: '2026-12-04T02:59:00Z', amount: 30 }], turnDate: '2026-12-03', none: null });
  });

  it('la hora local resultante corresponde al día de negocio en Ecuador (UTC-5)', () => {
    const local = new Date(markUtcDates('2026-12-04T02:59:00'));
    expect(local.getTime()).toBe(Date.UTC(2026, 11, 4, 2, 59, 0));
  });
});
