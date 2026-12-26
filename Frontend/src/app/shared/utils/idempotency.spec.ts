import { IdempotencyKeys, randomKey } from './idempotency';

describe('IdempotencyKeys', () => {
  it('reutiliza la clave al reintentar la misma solicitud', () => {
    const keys = new IdempotencyKeys();
    const first = keys.keyFor({ contractId: 1, amount: 10 });
    expect(keys.keyFor({ contractId: 1, amount: 10 })).toBe(first);
  });

  it('genera una clave nueva si cambia el contenido', () => {
    const keys = new IdempotencyKeys();
    const first = keys.keyFor({ contractId: 1, amount: 10 });
    expect(keys.keyFor({ contractId: 1, amount: 11 })).not.toBe(first);
  });

  it('tras confirmar la operación, la misma solicitud es un cobro nuevo con otra clave', () => {
    const keys = new IdempotencyKeys();
    const first = keys.keyFor({ contractId: 1, amount: 10 });
    keys.done();
    expect(keys.keyFor({ contractId: 1, amount: 10 })).not.toBe(first);
  });

  it('randomKey produce UUID v4 válidos para la API ([A-Za-z0-9-], 36 caracteres) y distintos', () => {
    const a = randomKey(), b = randomKey();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });
});
