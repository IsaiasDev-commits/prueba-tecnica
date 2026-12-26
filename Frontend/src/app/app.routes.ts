import { Routes } from '@angular/router';
import { authGuard, guestGuard, roleGuard } from './core/guards/guards';
import { ROLES } from './core/models/models';
import { MainLayoutComponent } from './layout/main-layout/main-layout.component';
/** Todas las funcionalidades se cargan de forma diferida (loadChildren) y se protegen por sesión y rol. */
export const routes: Routes = [
  {
    path: 'auth',
    canMatch: [guestGuard],
    loadChildren: () => import('./features/auth/auth.routes').then(m => m.AUTH_ROUTES),
  },
  {
    path: '',
    component: MainLayoutComponent,
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'home' },
      {
        path: 'home',
        loadChildren: () => import('./features/home/home.routes').then(m => m.HOME_ROUTES),
      },
      {
        path: 'dashboard',
        canMatch: [roleGuard],
        data: { roles: [ROLES.admin] },
        loadChildren: () => import('./features/dashboard/dashboard.routes').then(m => m.DASHBOARD_ROUTES),
      },
      {
        path: 'admin',
        canMatch: [roleGuard],
        data: { roles: [ROLES.admin] },
        loadChildren: () => import('./features/admin/admin.routes').then(m => m.ADMIN_ROUTES),
      },
      {
        path: 'manager',
        canMatch: [roleGuard],
        data: { roles: [ROLES.manager] },
        loadChildren: () => import('./features/manager/manager.routes').then(m => m.MANAGER_ROUTES),
      },
      {
        path: 'reports',
        canMatch: [roleGuard],
        data: { roles: [ROLES.admin, ROLES.manager] },
        loadChildren: () => import('./features/reports/reports.routes').then(m => m.REPORTS_ROUTES),
      },
      {
        path: 'cashier',
        canMatch: [roleGuard],
        data: { roles: [ROLES.cashier] },
        loadChildren: () => import('./features/cashier/cashier.routes').then(m => m.CASHIER_ROUTES),
      },
    ],
  },
  { path: '**', redirectTo: 'home' },
];
