import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { DailyIncome, ExportFormat, ExportReport } from '../models/models';
import { API, params } from './http';

/** Reportes de supervisión (administrador y gestor). */
@Injectable({ providedIn: 'root' })
export class ReportsApi {
  private http = inject(HttpClient);
  private url = `${API}/reports`;
  dailyIncome(date: string | null): Observable<DailyIncome> {
    return this.http.get<DailyIncome>(`${this.url}/daily-income`, { params: params({ date }) });
  }
  /** Archivo CSV o XLSX de pagos o turnos entre dos días (ambos incluidos). */
  export(report: ExportReport, from: string, to: string, format: ExportFormat): Observable<Blob> {
    return this.http.get(`${this.url}/${report}`, { params: params({ from, to, format }), responseType: 'blob' });
  }
}
