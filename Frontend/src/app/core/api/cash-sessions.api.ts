import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { CashSessionQuery, CashSessionSummary, PagedResult } from '../models/models';
import { API, params } from './http';

/** Historial de sesiones de caja y arqueos (administrador y gestor). */
@Injectable({ providedIn: 'root' })
export class CashSessionsApi {
  private http = inject(HttpClient);
  private url = `${API}/cash-sessions`;
  list(query: CashSessionQuery, page = 1, pageSize = 20): Observable<PagedResult<CashSessionSummary>> {
    return this.http.get<PagedResult<CashSessionSummary>>(this.url, { params: params({ ...query, page, pageSize }) });
  }
  get(id: number): Observable<CashSessionSummary> { return this.http.get<CashSessionSummary>(`${this.url}/${id}`); }
}
