import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { OperationIndicators, UserIndicators } from '../models/models';
import { API, params } from './http';

@Injectable({ providedIn: 'root' })
export class DashboardApi {
  private http = inject(HttpClient);
  users(): Observable<UserIndicators> { return this.http.get<UserIndicators>(`${API}/dashboard/users`); }
  operations(from: string | null, to: string | null): Observable<OperationIndicators> {
    return this.http.get<OperationIndicators>(`${API}/dashboard/operations`, { params: params({ from, to }) });
  }
}
