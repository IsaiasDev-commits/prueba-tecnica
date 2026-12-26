import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Signal, computed, inject, signal } from '@angular/core';
import { Observable, Subscription } from 'rxjs';
import { apiErrorMessage } from '../../core/http/api-error';

export type LoadStatus = 'idle' | 'loading' | 'loaded' | 'error';

/** Mensaje para el usuario a partir del error de una carga. */
export function loadErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'No se pudo conectar con el servidor.';
    const message = apiErrorMessage(error);
    if (message) return message;
  }
  return 'No se pudo cargar la información.';
}

/**
 * Estado de una carga de datos (valor + estado + error) expresado con signals.
 *
 * - Cada `load()` cancela la petición anterior: una respuesta lenta no pisa a una más reciente.
 * - Tras la primera carga correcta, `loaded()` sigue siendo true durante las recargas y ante un error de recarga
 *   (se conservan los datos y el interceptor ya notifica el error): la pantalla no vuelve al esqueleto.
 * - La suscripción se libera al destruirse el componente que la creó.
 */
export class Loadable<T> {
  private readonly _value: ReturnType<typeof signal<T>>;
  private readonly _status = signal<LoadStatus>('idle');
  private readonly _error = signal<string | null>(null);
  private readonly _hasData = signal(false);
  private subscription?: Subscription;

  readonly value: Signal<T>;
  readonly status = this._status.asReadonly();
  readonly error = this._error.asReadonly();
  /** Hay datos para mostrar (la primera carga terminó bien). */
  readonly loaded = this._hasData.asReadonly();
  readonly loading = computed(() => this._status() === 'loading');
  /** La primera carga falló: no hay datos que mostrar. */
  readonly failed = computed(() => this._status() === 'error' && !this._hasData());

  constructor(initial: T, destroyRef: DestroyRef) {
    this._value = signal<T>(initial);
    this.value = this._value.asReadonly();
    destroyRef.onDestroy(() => this.subscription?.unsubscribe());
  }

  /** Lanza la carga; `onLoaded` se ejecuta tras publicar el valor (p. ej. para ajustar la paginación). */
  load(source: Observable<T>, onLoaded?: (value: T) => void): void {
    this.subscription?.unsubscribe();
    this._status.set('loading');
    this._error.set(null);
    this.subscription = source.subscribe({
      next: value => {
        this._value.set(value);
        this._hasData.set(true);
        this._status.set('loaded');
        onLoaded?.(value);
      },
      error: (error: unknown) => {
        this._error.set(loadErrorMessage(error));
        this._status.set('error');
      },
    });
  }

  /** Descarta datos y petición en curso (p. ej. al cambiar de registro en una ficha) y vuelve al estado inicial. */
  reset(value: T): void {
    this.subscription?.unsubscribe();
    this._value.set(value);
    this._hasData.set(false);
    this._status.set('idle');
    this._error.set(null);
  }

  /** Actualiza el valor localmente (p. ej. tras una operación) sin volver a pedirlo. */
  set(value: T): void {
    this._value.set(value);
    this._hasData.set(true);
  }
}

/** Crea un Loadable ligado al ciclo de vida del componente (llamar en un inicializador de campo o constructor). */
export function loadable<T>(initial: T): Loadable<T> {
  return new Loadable<T>(initial, inject(DestroyRef));
}
