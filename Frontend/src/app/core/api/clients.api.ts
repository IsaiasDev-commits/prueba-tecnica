import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_ERROR_TOAST } from '../interceptors/interceptors';
import { BulkUpload, Client, ClientHistoryEvent, ClientRequest, PagedResult } from '../models/models';
import { DEFAULT_PAGE_SIZE } from '../../shared/state/server-page';
import { API, params, bulkUpload } from './http';

@Injectable({ providedIn: 'root' })
export class ClientsApi {
  private http = inject(HttpClient);
  private url = `${API}/clients`;
  list(search?: string | null, active?: boolean | null, page = 1, pageSize = DEFAULT_PAGE_SIZE): Observable<PagedResult<Client>> {
    return this.http.get<PagedResult<Client>>(this.url, { params: params({ search, active, page, pageSize }) });
  }
  get(id: number): Observable<Client> { return this.http.get<Client>(`${this.url}/${id}`); }
  /** Historial del cliente (contratos, pagos, anulaciones y atenciones), del más reciente al más antiguo. */
  history(id: number, page = 1, pageSize = DEFAULT_PAGE_SIZE): Observable<PagedResult<ClientHistoryEvent>> {
    return this.http.get<PagedResult<ClientHistoryEvent>>(`${this.url}/${id}/history`, { params: params({ page, pageSize }) });
  }
  /** Búsqueda por identificación: el 404 (cliente no registrado) lo maneja el componente. */
  byIdentification(identification: string): Observable<Client> {
    return this.http.get<Client>(`${this.url}/by-identification/${encodeURIComponent(identification)}`,
      { context: new HttpContext().set(SKIP_ERROR_TOAST, true) });
  }
  create(body: ClientRequest): Observable<Client> { return this.http.post<Client>(this.url, body); }
  update(id: number, body: ClientRequest): Observable<Client> { return this.http.put<Client>(`${this.url}/${id}`, body); }
  changeStatus(id: number, active: boolean): Observable<Client> { return this.http.patch<Client>(`${this.url}/${id}/status`, { active }); }
  delete(id: number): Observable<void> { return this.http.delete<void>(`${this.url}/${id}`); }
  bulk(file: File): Observable<BulkUpload> { return bulkUpload(this.http, `${this.url}/bulk`, file); }
}
