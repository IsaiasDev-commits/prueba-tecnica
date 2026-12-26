import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { CatalogItem, MethodPayment, Rol } from '../models/models';
import { API } from './http';

@Injectable({ providedIn: 'root' })
export class CatalogsApi {
  private http = inject(HttpClient);
  roles(): Observable<Rol[]> { return this.http.get<Rol[]>(`${API}/catalogs/roles`); }
  userStatuses(): Observable<CatalogItem[]> { return this.http.get<CatalogItem[]>(`${API}/catalogs/user-statuses`); }
  attentionStatuses(): Observable<CatalogItem[]> { return this.http.get<CatalogItem[]>(`${API}/catalogs/attention-statuses`); }
  contractStatuses(): Observable<CatalogItem[]> { return this.http.get<CatalogItem[]>(`${API}/catalogs/contract-statuses`); }

  methodPayments(): Observable<MethodPayment[]> { return this.http.get<MethodPayment[]>(`${API}/method-payments`); }
  createMethodPayment(description: string): Observable<MethodPayment> {
    return this.http.post<MethodPayment>(`${API}/method-payments`, { description });
  }
  updateMethodPayment(id: number, description: string): Observable<MethodPayment> {
    return this.http.put<MethodPayment>(`${API}/method-payments/${id}`, { description });
  }
  deleteMethodPayment(id: number): Observable<void> { return this.http.delete<void>(`${API}/method-payments/${id}`); }

  attentionTypes(): Observable<CatalogItem[]> { return this.http.get<CatalogItem[]>(`${API}/attention-types`); }
  createAttentionType(attentionTypeId: string, description: string): Observable<CatalogItem> {
    return this.http.post<CatalogItem>(`${API}/attention-types`, { attentionTypeId, description });
  }
  updateAttentionType(id: string, description: string): Observable<CatalogItem> {
    return this.http.put<CatalogItem>(`${API}/attention-types/${id}`, { attentionTypeId: id, description });
  }
  deleteAttentionType(id: string): Observable<void> { return this.http.delete<void>(`${API}/attention-types/${id}`); }
}
