import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { MenuItem } from '../models/models';
import { API } from './http';

@Injectable({ providedIn: 'root' })
export class MenuApi {
  private http = inject(HttpClient);
  get(): Observable<MenuItem[]> { return this.http.get<MenuItem[]>(`${API}/menu`); }
}
