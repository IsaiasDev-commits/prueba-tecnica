import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { InternetService, ServiceRequest } from '../models/models';
import { API, params } from './http';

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
