import { Routes } from '@angular/router';
import { CashSessionsComponent } from './cash-sessions/cash-sessions.component';
import { DailyIncomeComponent } from './daily-income/daily-income.component';
import { ReportExportComponent } from './report-export/report-export.component';

/** Reportes de supervisión (administrador y gestor). Rutas cargadas de forma diferida desde app.routes.ts. */
export const REPORTS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'cash-sessions' },
  { path: 'cash-sessions', component: CashSessionsComponent, title: 'Arqueos de caja' },
  { path: 'daily-income', component: DailyIncomeComponent, title: 'Resumen diario' },
  { path: 'export', component: ReportExportComponent, title: 'Exportar reportes' },
];
