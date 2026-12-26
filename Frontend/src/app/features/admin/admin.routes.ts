import { Routes } from '@angular/router';
import { AdminAuditComponent } from './admin-audit/admin-audit.component';
import { AdminCashesComponent } from './admin-cashes/admin-cashes.component';
import { AdminCatalogsComponent } from './admin-catalogs/admin-catalogs.component';
import { AdminServicesComponent } from './admin-services/admin-services.component';
import { AdminUsersComponent } from './admin-users/admin-users.component';

/** Mantenimiento del Administrador. Rutas cargadas de forma diferida desde app.routes.ts. */
export const ADMIN_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'users' },
  { path: 'users', component: AdminUsersComponent, title: 'Usuarios' },
  { path: 'cashes', component: AdminCashesComponent, title: 'Cajas' },
  { path: 'services', component: AdminServicesComponent, title: 'Servicios' },
  { path: 'catalogs', component: AdminCatalogsComponent, title: 'Catálogos' },
  { path: 'audit', component: AdminAuditComponent, title: 'Auditoría' },
];
