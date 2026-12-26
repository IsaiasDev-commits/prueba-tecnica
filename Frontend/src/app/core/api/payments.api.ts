import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Payment, PagedResult } from '../models/models';
import { DEFAULT_PAGE_SIZE } from '../../shared/state/server-page';
import { API, params } from './http';

@Injectable({ providedIn: 'root' })
export class PaymentsApi {
  private http = inject(HttpClient);
  private url = `${API}/payments`;
  list(clientId?: number | null, contractId?: number | null, page = 1, pageSize = DEFAULT_PAGE_SIZE): Observable<PagedResult<Payment>> {
    return this.http.get<PagedResult<Payment>>(this.url, { params: params({ clientId, contractId, page, pageSize }) });
  }
  /** Registra un pago; con `idempotencyKey`, reintentar la misma solicitud no cobra dos veces. */
  create(body: { turnId: number; contractId: number; amount: number | null; methodPaymentId: number | null; reference: string | null },
         idempotencyKey?: string): Observable<Payment> {
    return this.http.post<Payment>(this.url, body, idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {});
  }
  /** Comprobante del pago en PDF (también de un pago anulado, marcado como tal). */
  receipt(id: number): Observable<Blob> { return this.http.get(`${this.url}/${id}/receipt`, { responseType: 'blob' }); }
}
