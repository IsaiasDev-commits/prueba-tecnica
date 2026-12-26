import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Contract, PagedResult } from '../models/models';
import { DEFAULT_PAGE_SIZE } from '../../shared/state/server-page';
import { API, params } from './http';

@Injectable({ providedIn: 'root' })
export class ContractsApi {
  private http = inject(HttpClient);
  private url = `${API}/contracts`;
  list(clientId?: number | null, statusId?: string | null, page = 1, pageSize = DEFAULT_PAGE_SIZE): Observable<PagedResult<Contract>> {
    return this.http.get<PagedResult<Contract>>(this.url, { params: params({ clientId, statusId, page, pageSize }) });
  }
  create(body: { turnId: number; clientId: number; serviceId: number; methodPaymentId: number; termMonths: number }): Observable<Contract> {
    return this.http.post<Contract>(this.url, body);
  }
  changeService(id: number, turnId: number, newServiceId: number): Observable<Contract> {
    return this.http.post<Contract>(`${this.url}/${id}/change-service`, { turnId, newServiceId });
  }
  changePaymentMethod(id: number, turnId: number, methodPaymentId: number): Observable<Contract> {
    return this.http.post<Contract>(`${this.url}/${id}/change-payment-method`, { turnId, methodPaymentId });
  }
  cancel(id: number, turnId: number, reason: string | null): Observable<Contract> {
    return this.http.post<Contract>(`${this.url}/${id}/cancel`, { turnId, reason });
  }
}
