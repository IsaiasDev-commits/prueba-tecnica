import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef } from '@angular/core';
import { Subject, of, throwError } from 'rxjs';
import { Loadable, loadErrorMessage } from './loadable';

class FakeDestroyRef implements DestroyRef {
  private callbacks: (() => void)[] = [];
  destroyed = false;
  onDestroy(callback: () => void): () => void {
    this.callbacks.push(callback);
    return () => undefined;
  }
  destroy(): void {
    this.destroyed = true;
    this.callbacks.forEach(c => c());
  }
}

describe('Loadable', () => {
  it('pasa de loading a loaded con el valor recibido', () => {
    const source = new Subject<number[]>();
    const state = new Loadable<number[]>([], new FakeDestroyRef());
    state.load(source);
    expect(state.loading()).toBe(true);
    expect(state.loaded()).toBe(false);
    source.next([1, 2]);
    expect(state.status()).toBe('loaded');
    expect(state.value()).toEqual([1, 2]);
    expect(state.loaded()).toBe(true);
  });

  it('un error en la primera carga deja failed() con el mensaje del backend y sin quedarse cargando', () => {
    const state = new Loadable<number[]>([], new FakeDestroyRef());
    const error = new HttpErrorResponse({ status: 403, error: { status: 403, detail: 'Sin permisos.', code: 'forbidden' } });
    state.load(throwError(() => error));
    expect(state.loading()).toBe(false);
    expect(state.failed()).toBe(true);
    expect(state.error()).toBe('Sin permisos.');
  });

  it('un error al recargar conserva los datos ya mostrados', () => {
    const state = new Loadable<number[]>([], new FakeDestroyRef());
    state.load(of([7]));
    state.load(throwError(() => new Error('x')));
    expect(state.loaded()).toBe(true);
    expect(state.failed()).toBe(false);
    expect(state.value()).toEqual([7]);
    expect(state.status()).toBe('error');
  });

  it('una nueva carga cancela la anterior: la respuesta tardía no pisa a la reciente', () => {
    const slow = new Subject<string>();
    const state = new Loadable<string>('', new FakeDestroyRef());
    state.load(slow);
    state.load(of('reciente'));
    slow.next('tardía');
    expect(state.value()).toBe('reciente');
    expect(slow.observed).toBe(false);
  });

  it('onLoaded recibe el valor ya publicado y no se llama si la carga falla', () => {
    const state = new Loadable<number[]>([], new FakeDestroyRef());
    const seen: number[][] = [];
    state.load(of([3]), v => seen.push([...v, ...state.value()]));
    expect(seen).toEqual([[3, 3]]);
    state.load(throwError(() => new Error('x')), () => seen.push([]));
    expect(seen.length).toBe(1);
  });

  it('reset descarta los datos y la respuesta pendiente', () => {
    const state = new Loadable<number[]>([], new FakeDestroyRef());
    state.load(of([1]));
    const late = new Subject<number[]>();
    state.load(late);
    state.reset([]);
    late.next([9]);
    expect(state.value()).toEqual([]);
    expect(state.loaded()).toBe(false);
    expect(state.status()).toBe('idle');
  });

  it('se desuscribe al destruirse el componente', () => {
    const source = new Subject<number>();
    const ref = new FakeDestroyRef();
    const state = new Loadable<number>(0, ref);
    state.load(source);
    ref.destroy();
    expect(source.observed).toBe(false);
  });

  it('mensajes por defecto para errores sin cuerpo y sin conexión', () => {
    expect(loadErrorMessage(new HttpErrorResponse({ status: 0 }))).toBe('No se pudo conectar con el servidor.');
    expect(loadErrorMessage(new HttpErrorResponse({ status: 500 }))).toBe('No se pudo cargar la información.');
  });
});
