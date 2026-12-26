/**
 * Claves `Idempotency-Key` para operaciones que no deben repetirse (registrar un pago).
 *
 * La clave se asocia al contenido de la solicitud: reintentar exactamente lo mismo (p. ej. tras perder la respuesta
 * por un corte de red) reutiliza la clave y el servidor devuelve el pago ya registrado; cambiar cualquier dato
 * genera una clave nueva. Tras una respuesta correcta se descarta.
 */
export class IdempotencyKeys {
  private body: string | null = null;
  private key: string | null = null;

  /** Clave para esta solicitud: la anterior si el contenido no cambió desde el último intento sin confirmar. */
  keyFor(request: unknown): string {
    const body = JSON.stringify(request);
    if (this.key === null || body !== this.body) {
      this.body = body;
      this.key = randomKey();
    }
    return this.key;
  }

  /** La operación se confirmó: la próxima solicitud lleva una clave nueva. */
  done(): void {
    this.body = null;
    this.key = null;
  }
}

/**
 * UUID v4 con `crypto.getRandomValues`, disponible también fuera de contextos seguros (la aplicación puede servirse por
 * HTTP en una red interna, donde `crypto.randomUUID` no existe).
 */
export function randomKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
