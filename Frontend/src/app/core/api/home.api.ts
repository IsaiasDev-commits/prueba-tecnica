import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { HomeSummary } from '../models/models';
import { API } from './http';

@Injectable({ providedIn: 'root' })
export class HomeApi {
  private http = inject(HttpClient);
  summary(): Observable<HomeSummary> { return this.http.get<HomeSummary>(`${API}/home/summary`); }
}
