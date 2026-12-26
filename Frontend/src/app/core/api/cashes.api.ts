import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Cash, CashSession, CashSessionSummary, CloseCashRequest } from '../models/models';
import { API } from './http';

@Injectable({ providedIn: 'root' })
export class CashesApi {
  private http = inject(HttpClient);
  private url = `${API}/cashes`;
  list(): Observable<Cash[]> { return this.http.get<Cash[]>(this.url); }
  mine(): Observable<Cash[]> { return this.http.get<Cash[]>(`${this.url}/mine`); }
  create(body: { cashDescription: string; active: boolean }): Observable<Cash> { return this.http.post<Cash>(this.url, body); }
  update(id: number, body: { cashDescription: string; active: boolean }): Observable<Cash> { return this.http.put<Cash>(`${this.url}/${id}`, body); }
  delete(id: number): Observable<void> { return this.http.delete<void>(`${this.url}/${id}`); }
  assign(id: number, userId: number): Observable<Cash> { return this.http.post<Cash>(`${this.url}/${id}/users`, { userId }); }
  unassign(id: number, userId: number): Observable<Cash> { return this.http.delete<Cash>(`${this.url}/${id}/users/${userId}`); }
  session(): Observable<CashSession | null> { return this.http.get<CashSession | null>(`${this.url}/session`); }
  /** Arqueo previo de la caja abierta del cajero: cobros por forma de pago y efectivo esperado. */
  sessionSummary(): Observable<CashSessionSummary> { return this.http.get<CashSessionSummary>(`${this.url}/session/summary`); }
  open(id: number, openingAmount: number): Observable<CashSession> {
    return this.http.post<CashSession>(`${this.url}/${id}/open`, { openingAmount });
  }
  /** Cierre con arqueo; devuelve el resultado (cuadrado o con diferencia). */
  close(id: number, body: CloseCashRequest): Observable<CashSessionSummary> {
    return this.http.post<CashSessionSummary>(`${this.url}/${id}/close`, body);
  }
}
