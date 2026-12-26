import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { AuditLog, AuditQuery, PagedResult } from '../models/models';
import { API, params } from './http';

/** Registro de auditoría (solo administrador). */
@Injectable({ providedIn: 'root' })
export class AuditApi {
  private http = inject(HttpClient);
  private url = `${API}/audit`;
  list(query: AuditQuery, page = 1, pageSize = 20): Observable<PagedResult<AuditLog>> {
    return this.http.get<PagedResult<AuditLog>>(this.url, { params: params({ ...query, page, pageSize }) });
  }
  /** Acciones que puede registrar la auditoría, para el filtro. */
  actions(): Observable<string[]> { return this.http.get<string[]>(`${this.url}/actions`); }
}
