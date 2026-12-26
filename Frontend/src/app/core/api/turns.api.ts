import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_LOADING } from '../interceptors/interceptors';
import { Turn, PagedResult } from '../models/models';
import { DEFAULT_PAGE_SIZE } from '../../shared/state/server-page';
import { API, params } from './http';

@Injectable({ providedIn: 'root' })
export class TurnsApi {
  private http = inject(HttpClient);
  private url = `${API}/turns`;
  list(filter: { cashId?: number | null; date?: string | null; statusId?: string | null; onlyMine?: boolean }, page = 1,
       pageSize = DEFAULT_PAGE_SIZE): Observable<PagedResult<Turn>> {
    return this.http.get<PagedResult<Turn>>(this.url, { params: params({ ...filter, page, pageSize }) });
  }
  /** Cola de la caja; `background` evita el overlay de carga en refrescos automáticos. */
  queue(cashId: number, background = false): Observable<Turn[]> {
    return this.http.get<Turn[]>(`${this.url}/queue/${cashId}`, { context: new HttpContext().set(SKIP_LOADING, background) });
  }
  create(cashId: number, attentionTypeId: string): Observable<Turn> { return this.http.post<Turn>(this.url, { cashId, attentionTypeId }); }
  update(id: number, cashId: number): Observable<Turn> { return this.http.put<Turn>(`${this.url}/${id}`, { cashId }); }
  delete(id: number): Observable<void> { return this.http.delete<void>(`${this.url}/${id}`); }
  call(id: number): Observable<Turn> { return this.http.post<Turn>(`${this.url}/${id}/call`, {}); }
  finish(id: number): Observable<Turn> { return this.http.post<Turn>(`${this.url}/${id}/finish`, {}); }
  cancel(id: number): Observable<Turn> { return this.http.post<Turn>(`${this.url}/${id}/cancel`, {}); }
}
