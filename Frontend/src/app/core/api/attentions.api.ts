import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Attention, PagedResult } from '../models/models';
import { DEFAULT_PAGE_SIZE } from '../../shared/state/server-page';
import { API, params } from './http';

@Injectable({ providedIn: 'root' })
export class AttentionsApi {
  private http = inject(HttpClient);
  private url = `${API}/attentions`;
  list(turnId?: number | null, clientId?: number | null, page = 1, pageSize = DEFAULT_PAGE_SIZE): Observable<PagedResult<Attention>> {
    return this.http.get<PagedResult<Attention>>(this.url, { params: params({ turnId, clientId, page, pageSize }) });
  }
  create(body: { turnId: number; clientId: number; detail: string }): Observable<Attention> {
    return this.http.post<Attention>(this.url, body);
  }
}
