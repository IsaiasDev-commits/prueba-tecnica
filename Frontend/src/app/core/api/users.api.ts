import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { BulkUpload, CreateUserRequest, UpdateUserRequest, User, PagedResult } from '../models/models';
import { DEFAULT_PAGE_SIZE } from '../../shared/state/server-page';
import { API, params, bulkUpload } from './http';

@Injectable({ providedIn: 'root' })
export class UsersApi {
  private http = inject(HttpClient);
  private url = `${API}/users`;
  list(filter: { rolId?: number | null; statusId?: string | null; search?: string | null } = {}, page = 1,
       pageSize = DEFAULT_PAGE_SIZE): Observable<PagedResult<User>> {
    return this.http.get<PagedResult<User>>(this.url, { params: params({ ...filter, page, pageSize }) });
  }
  pending(): Observable<User[]> { return this.http.get<User[]>(`${this.url}/pending`); }
  get(id: number): Observable<User> { return this.http.get<User>(`${this.url}/${id}`); }
  create(body: CreateUserRequest): Observable<User> { return this.http.post<User>(this.url, body); }
  update(id: number, body: UpdateUserRequest): Observable<User> { return this.http.put<User>(`${this.url}/${id}`, body); }
  changeStatus(id: number, statusId: string): Observable<User> { return this.http.patch<User>(`${this.url}/${id}/status`, { statusId }); }
  approve(id: number): Observable<User> { return this.http.post<User>(`${this.url}/${id}/approve`, {}); }
  reject(id: number): Observable<void> { return this.http.post<void>(`${this.url}/${id}/reject`, {}); }
  delete(id: number): Observable<void> { return this.http.delete<void>(`${this.url}/${id}`); }
  bulk(file: File): Observable<BulkUpload> { return bulkUpload(this.http, `${this.url}/bulk`, file); }
}
