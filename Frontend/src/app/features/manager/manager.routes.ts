import { Routes } from '@angular/router';
import { ManagerCashesComponent } from './manager-cashes/manager-cashes.component';
import { ManagerTurnsComponent } from './manager-turns/manager-turns.component';
import { ManagerUsersComponent } from './manager-users/manager-users.component';

/** Funcionalidades del rol Gestor. Rutas cargadas de forma diferida desde app.routes.ts. */
export const MANAGER_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'turns' },
  { path: 'cashes', component: ManagerCashesComponent, title: 'Asignación de cajas' },
  { path: 'turns', component: ManagerTurnsComponent, title: 'Turnos' },
  { path: 'users', component: ManagerUsersComponent, title: 'Registro de usuarios' },
];
