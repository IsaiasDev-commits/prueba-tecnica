import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { BulkUpload, ImportJob } from '../models/models';

/** Prefijo de la API (proxy de desarrollo o nginx en producción). */
export const API = environment.apiUrl;

/** Construye HttpParams ignorando valores vacíos. */
export function params(values: Record<string, string | number | boolean | null | undefined>): HttpParams {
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

/** 202: trabajo nuevo; 200: el mismo archivo ya estaba cargado y se devuelve su trabajo. */
export function bulkUpload(http: HttpClient, url: string, file: File): Observable<BulkUpload> {
  return http.post<ImportJob>(url, upload(file), { observe: 'response' })
    .pipe(map(r => ({ job: r.body!, duplicate: r.status === 200 })));
}
