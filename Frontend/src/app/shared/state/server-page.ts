import { DestroyRef, Signal, computed, inject, signal } from '@angular/core';
import { Observable, forkJoin, map, of, switchMap, throwError } from 'rxjs';
import { PagedResult } from '../../core/models/models';
import { Loadable } from './loadable';

export const DEFAULT_PAGE_SIZE = 20;
/** Máximo `pageSize` que acepta la API. */
export const MAX_PAGE_SIZE = 100;
/** Tope de páginas que `allPages` está dispuesto a pedir (10 000 registros). */
export const MAX_ALL_PAGES = 100;

const empty = <T>(pageSize: number): PagedResult<T> => ({ items: [], page: 1, pageSize, totalCount: 0 });

/**
 * Listado paginado en el servidor: cada página se pide a la API con sus filtros actuales.
 *
 * - Hereda el comportamiento de `Loadable`: una petición nueva cancela la anterior y los datos se conservan durante
 *   las recargas.
 * - Si la página pedida quedó vacía (p. ej. tras eliminar el último registro de la última página), salta a la
 *   última página con datos.
 */
export class ServerPage<T> {
  readonly state: Loadable<PagedResult<T>>;
  readonly page = signal(1);
  readonly items: Signal<T[]>;
  readonly total: Signal<number>;

  constructor(
    private readonly fetch: (page: number, pageSize: number) => Observable<PagedResult<T>>,
    readonly pageSize: number,
    destroyRef: DestroyRef,
  ) {
    this.state = new Loadable<PagedResult<T>>(empty<T>(pageSize), destroyRef);
    this.items = computed(() => this.state.value().items);
    this.total = computed(() => this.state.value().totalCount);
  }

  /** Carga la página indicada (por defecto, la actual). */
  load(page = this.page()): void {
    this.page.set(page);
    this.state.load(this.fetch(page, this.pageSize), result => {
      const last = Math.max(1, Math.ceil(result.totalCount / this.pageSize));
      if (result.items.length === 0 && page > last) this.load(last);
    });
  }

  /** Vuelve a la primera página (p. ej. al cambiar un filtro). */
  reset(): void { this.load(1); }
}

/** Crea un listado paginado ligado al ciclo de vida del componente (llamar en un inicializador de campo). */
export function serverPage<T>(fetch: (page: number, pageSize: number) => Observable<PagedResult<T>>,
                              pageSize = DEFAULT_PAGE_SIZE): ServerPage<T> {
  return new ServerPage<T>(fetch, pageSize, inject(DestroyRef));
}

/**
 * Descarga todas las páginas de un listado acotado por naturaleza (contratos de un cliente, atenciones de un turno,
 * cajeros activos). No trunca en silencio: si el conjunto supera `MAX_ALL_PAGES` páginas, falla con un error en vez
 * de devolver una lista incompleta.
 */
export function allPages<T>(fetch: (page: number, pageSize: number) => Observable<PagedResult<T>>): Observable<T[]> {
  return fetch(1, MAX_PAGE_SIZE).pipe(switchMap(first => {
    const pages = Math.ceil(first.totalCount / MAX_PAGE_SIZE);
    if (pages > MAX_ALL_PAGES) return throwError(() => new Error(`El listado tiene ${first.totalCount} registros; demasiados para cargarlos completos.`));
    if (pages <= 1) return of(first.items);
    const rest = Array.from({ length: pages - 1 }, (_, i) => fetch(i + 2, MAX_PAGE_SIZE));
    return forkJoin(rest).pipe(map(more => first.items.concat(...more.map(r => r.items))));
  }));
}
