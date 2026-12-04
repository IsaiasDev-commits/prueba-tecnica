import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { SKIP_ERROR_TOAST, SKIP_LOADING } from '../interceptors/interceptors';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  Attention, BulkResult, Cash, CashSession, CatalogItem, Client, ClientRequest, Contract, CreateUserRequest, HomeSummary,
  InternetService, MenuItem, MethodPayment, OperationIndicators, Payment, Rol, ServiceRequest, Turn, UpdateUserRequest, User,
  UserIndicators,
} from '../models/models';

const API = environment.apiUrl;

/** Construye HttpParams ignorando valores vacíos. */
function params(values: Record<string, string | number | boolean | null | undefined>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(values)) {
    if (v !== null && v !== undefined && v !== '') p = p.set(k, String(v));
  }
  return p;
}

function upload(file: File): FormData {
  const data = new FormData();
  data.append('file', file, file.name);
  return data;
}

@Injectable({ providedIn: 'root' })
export class MenuApi {
  private http = inject(HttpClient);
  get(): Observable<MenuItem[]> { return this.http.get<MenuItem[]>(`${API}/menu`); }
}

@Injectable({ providedIn: 'root' })
export class HomeApi {
  private http = inject(HttpClient);
  summary(): Observable<HomeSummary> { return this.http.get<HomeSummary>(`${API}/home/summary`); }
}

@Injectable({ providedIn: 'root' })
export class DashboardApi {
  private http = inject(HttpClient);
  users(): Observable<UserIndicators> { return this.http.get<UserIndicators>(`${API}/dashboard/users`); }
  operations(from: string | null, to: string | null): Observable<OperationIndicators> {
    return this.http.get<OperationIndicators>(`${API}/dashboard/operations`, { params: params({ from, to }) });
  }
}

@Injectable({ providedIn: 'root' })
export class UsersApi {
  private http = inject(HttpClient);
  private url = `${API}/users`;
  list(filter: { rolId?: number | null; statusId?: string | null; search?: string | null } = {}): Observable<User[]> {
    return this.http.get<User[]>(this.url, { params: params(filter) });
  }
  pending(): Observable<User[]> { return this.http.get<User[]>(`${this.url}/pending`); }
  get(id: number): Observable<User> { return this.http.get<User>(`${this.url}/${id}`); }
  create(body: CreateUserRequest): Observable<User> { return this.http.post<User>(this.url, body); }
  update(id: number, body: UpdateUserRequest): Observable<User> { return this.http.put<User>(`${this.url}/${id}`, body); }
  changeStatus(id: number, statusId: string): Observable<User> { return this.http.patch<User>(`${this.url}/${id}/status`, { statusId }); }
  approve(id: number): Observable<User> { return this.http.post<User>(`${this.url}/${id}/approve`, {}); }
  reject(id: number): Observable<void> { return this.http.post<void>(`${this.url}/${id}/reject`, {}); }
  delete(id: number): Observable<void> { return this.http.delete<void>(`${this.url}/${id}`); }
  bulk(file: File): Observable<BulkResult> { return this.http.post<BulkResult>(`${this.url}/bulk`, upload(file)); }
}

@Injectable({ providedIn: 'root' })
export class ClientsApi {
  private http = inject(HttpClient);
  private url = `${API}/clients`;
  list(search?: string | null, active?: boolean | null): Observable<Client[]> {
    return this.http.get<Client[]>(this.url, { params: params({ search, active }) });
  }
  get(id: number): Observable<Client> { return this.http.get<Client>(`${this.url}/${id}`); }
  /** Búsqueda por identificación: el 404 (cliente no registrado) lo maneja el componente. */
  byIdentification(identification: string): Observable<Client> {
    return this.http.get<Client>(`${this.url}/by-identification/${encodeURIComponent(identification)}`,
      { context: new HttpContext().set(SKIP_ERROR_TOAST, true) });
  }
  create(body: ClientRequest): Observable<Client> { return this.http.post<Client>(this.url, body); }
  update(id: number, body: ClientRequest): Observable<Client> { return this.http.put<Client>(`${this.url}/${id}`, body); }
  changeStatus(id: number, active: boolean): Observable<Client> { return this.http.patch<Client>(`${this.url}/${id}/status`, { active }); }
  delete(id: number): Observable<void> { return this.http.delete<void>(`${this.url}/${id}`); }
  bulk(file: File): Observable<BulkResult> { return this.http.post<BulkResult>(`${this.url}/bulk`, upload(file)); }
}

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
  open(id: number): Observable<CashSession> { return this.http.post<CashSession>(`${this.url}/${id}/open`, {}); }
  close(id: number): Observable<void> { return this.http.post<void>(`${this.url}/${id}/close`, {}); }
}

@Injectable({ providedIn: 'root' })
export class TurnsApi {
  private http = inject(HttpClient);
  private url = `${API}/turns`;
  list(filter: { cashId?: number | null; date?: string | null; statusId?: string | null; onlyMine?: boolean }): Observable<Turn[]> {
    return this.http.get<Turn[]>(this.url, { params: params(filter) });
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

@Injectable({ providedIn: 'root' })
export class ContractsApi {
  private http = inject(HttpClient);
  private url = `${API}/contracts`;
  list(clientId?: number | null, statusId?: string | null): Observable<Contract[]> {
    return this.http.get<Contract[]>(this.url, { params: params({ clientId, statusId }) });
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

@Injectable({ providedIn: 'root' })
export class PaymentsApi {
  private http = inject(HttpClient);
  private url = `${API}/payments`;
  list(clientId?: number | null, contractId?: number | null): Observable<Payment[]> {
    return this.http.get<Payment[]>(this.url, { params: params({ clientId, contractId }) });
  }
  create(body: { turnId: number; contractId: number; amount: number | null; methodPaymentId: number | null; reference: string | null }): Observable<Payment> {
    return this.http.post<Payment>(this.url, body);
  }
}

@Injectable({ providedIn: 'root' })
export class AttentionsApi {
  private http = inject(HttpClient);
  private url = `${API}/attentions`;
  list(turnId?: number | null, clientId?: number | null): Observable<Attention[]> {
    return this.http.get<Attention[]>(this.url, { params: params({ turnId, clientId }) });
  }
  create(body: { turnId: number; clientId: number; detail: string }): Observable<Attention> {
    return this.http.post<Attention>(this.url, body);
  }
}

@Injectable({ providedIn: 'root' })
export class ServicesApi {
  private http = inject(HttpClient);
  private url = `${API}/services`;
  list(active?: boolean | null): Observable<InternetService[]> {
    return this.http.get<InternetService[]>(this.url, { params: params({ active }) });
  }
  create(body: ServiceRequest): Observable<InternetService> { return this.http.post<InternetService>(this.url, body); }
  update(id: number, body: ServiceRequest): Observable<InternetService> { return this.http.put<InternetService>(`${this.url}/${id}`, body); }
  delete(id: number): Observable<void> { return this.http.delete<void>(`${this.url}/${id}`); }
}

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
