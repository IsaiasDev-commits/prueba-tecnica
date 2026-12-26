import { Routes } from '@angular/router';
import { DashboardComponent } from './dashboard/dashboard.component';

/** Indicadores del Administrador. Rutas cargadas de forma diferida desde app.routes.ts. */
export const DASHBOARD_ROUTES: Routes = [
  { path: '', component: DashboardComponent, title: 'Dashboard' },
];
