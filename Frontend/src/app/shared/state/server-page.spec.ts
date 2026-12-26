import { DestroyRef } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { PagedResult } from '../../core/models/models';
import { MAX_ALL_PAGES, MAX_PAGE_SIZE, ServerPage, allPages } from './server-page';

const destroyRef: DestroyRef = { onDestroy: () => () => undefined, destroyed: false } as unknown as DestroyRef;

/** API falsa sobre `total` registros numerados desde 1; registra las páginas pedidas. */
function fakeApi(total: number) {
  const calls: { page: number; pageSize: number }[] = [];
  const fetch = (page: number, pageSize: number): Observable<PagedResult<number>> => {
    calls.push({ page, pageSize });
    const items = Array.from({ length: total }, (_, i) => i + 1).slice((page - 1) * pageSize, page * pageSize);
    return of({ items, page, pageSize, totalCount: total });
  };
  return { fetch, calls };
}

describe('ServerPage', () => {
  it('pide al servidor la página y el tamaño indicados y expone items y total', () => {
    const api = fakeApi(45);
    const list = new ServerPage(api.fetch, 20, destroyRef);
    list.load(2);
    expect(api.calls).toEqual([{ page: 2, pageSize: 20 }]);
    expect(list.page()).toBe(2);
    expect(list.items()).toEqual(Array.from({ length: 20 }, (_, i) => i + 21));
    expect(list.total()).toBe(45);
  });

  it('sin argumento recarga la página actual y reset() vuelve a la primera', () => {
    const api = fakeApi(45);
    const list = new ServerPage(api.fetch, 20, destroyRef);
    list.load(3);
    list.load();
    list.reset();
    expect(api.calls.map(c => c.page)).toEqual([3, 3, 1]);
    expect(list.page()).toBe(1);
  });

  it('si la página quedó vacía porque ya no existe, salta a la última con datos', () => {
    const api = fakeApi(40);
    const list = new ServerPage(api.fetch, 20, destroyRef);
    list.load(3);
    expect(api.calls.map(c => c.page)).toEqual([3, 2]);
    expect(list.page()).toBe(2);
    expect(list.items()[0]).toBe(21);
  });

  it('con cero registros se queda en la página 1 sin reintentar', () => {
    const api = fakeApi(0);
    const list = new ServerPage(api.fetch, 20, destroyRef);
    list.load(1);
    expect(api.calls.length).toBe(1);
    expect(list.items()).toEqual([]);
    expect(list.total()).toBe(0);
  });
});

describe('allPages', () => {
  it('con una sola página hace una única petición del tamaño máximo', () => {
    const api = fakeApi(7);
    let result: number[] = [];
    allPages(api.fetch).subscribe(r => (result = r));
    expect(api.calls).toEqual([{ page: 1, pageSize: MAX_PAGE_SIZE }]);
    expect(result).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('reúne todas las páginas en orden', () => {
    const api = fakeApi(250);
    let result: number[] = [];
    allPages(api.fetch).subscribe(r => (result = r));
    expect(api.calls.map(c => c.page)).toEqual([1, 2, 3]);
    expect(result.length).toBe(250);
    expect(result[0]).toBe(1);
    expect(result[249]).toBe(250);
  });

  it('falla en vez de truncar si el listado supera el tope de páginas', () => {
    const total = MAX_PAGE_SIZE * MAX_ALL_PAGES + 1;
    const fetch = (page: number, pageSize: number) => of<PagedResult<number>>({ items: [], page, pageSize, totalCount: total });
    let error: unknown; let value: unknown;
    allPages(fetch).subscribe({ next: v => (value = v), error: e => (error = e) });
    expect(value).toBeUndefined();
    expect(String(error)).toContain(String(total));
  });

  it('propaga el error de cualquier página', () => {
    const fetch = (page: number, pageSize: number) => page === 2
      ? throwError(() => new Error('caída'))
      : of<PagedResult<number>>({ items: [1], page, pageSize, totalCount: 150 });
    let error: unknown;
    allPages(fetch).subscribe({ error: e => (error = e) });
    expect(String(error)).toContain('caída');
  });
});
