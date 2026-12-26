import { Routes } from '@angular/router';
import { CashProcessComponent } from './cash-process/cash-process.component';
import { ClientsComponent } from './clients/clients.component';

/** Funcionalidades exclusivas del rol Cajero. Rutas cargadas de forma diferida desde app.routes.ts. */
export const CASHIER_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'cash' },
  { path: 'cash', component: CashProcessComponent, title: 'Procesos de caja' },
  { path: 'clients', component: ClientsComponent, title: 'Clientes' },
];
