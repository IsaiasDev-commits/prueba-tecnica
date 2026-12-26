import { DestroyRef, inject, signal } from '@angular/core';
import { Observable, Subscription, finalize } from 'rxjs';

/**
 * Guarda de envío para operaciones que modifican datos (contratar, pagar, anular…).
 *
 * - Mientras hay una operación en curso `active()` es true (para deshabilitar botones) y un segundo `run()` se ignora:
 *   un doble clic no envía dos veces la misma operación.
 * - `active()` vuelve a false tanto si la operación termina bien como si falla (el interceptor ya notifica el error).
 * - No sustituye a la idempotencia en el servidor: protege la interfaz, no la API.
 */
export class Submission {
  private readonly _active = signal(false);
  private subscription?: Subscription;
  readonly active = this._active.asReadonly();

  constructor(destroyRef: DestroyRef) {
    destroyRef.onDestroy(() => this.subscription?.unsubscribe());
  }

  /** Ejecuta la operación si no hay otra en curso; devuelve false si se ignoró. */
  run<T>(operation: Observable<T>, onSuccess: (value: T) => void, onError?: (error: unknown) => void): boolean {
    if (this._active()) return false;
    this._active.set(true);
    this.subscription = operation.pipe(finalize(() => this._active.set(false))).subscribe({ next: onSuccess, error: e => onError?.(e) });
    return true;
  }
}

/** Crea una Submission ligada al ciclo de vida del componente. */
export function submission(): Submission {
  return new Submission(inject(DestroyRef));
}
