import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_LOADING } from '../interceptors/interceptors';
import { ImportError, ImportJob, PagedResult } from '../models/models';
import { API, params } from './http';

@Injectable({ providedIn: 'root' })
export class ImportsApi {
  private http = inject(HttpClient);
  private url = `${API}/imports`;

  /** Consulta de progreso: en segundo plano, sin el indicador global de carga. */
  get(id: string): Observable<ImportJob> {
    return this.http.get<ImportJob>(`${this.url}/${id}`, { context: new HttpContext().set(SKIP_LOADING, true) });
  }
  errors(id: string, page: number, pageSize: number): Observable<PagedResult<ImportError>> {
    return this.http.get<PagedResult<ImportError>>(`${this.url}/${id}/errors`, { params: params({ page, pageSize }) });
  }
  errorsCsv(id: string): Observable<Blob> {
    return this.http.get(`${this.url}/${id}/errors.csv`, { responseType: 'blob' });
  }
}
