import { NgModule } from '@angular/core';
import { RouterModule, Routes, TitleStrategy } from '@angular/router';
import { AppTitleStrategy } from './core/services/title.strategy';
import { authGuard, guestGuard, roleGuard } from './core/guards/guards';
import { ROLES } from './core/models/models';
import { MainLayoutComponent } from './layout/layout.components';

/** Todas las funcionalidades se cargan como módulos lazy (loadChildren) y se protegen por sesión y rol. */
const routes: Routes = [
  {
    path: 'auth',
    canMatch: [guestGuard],
    loadChildren: () => import('./features/auth/auth.module').then(m => m.AuthModule),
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
        loadChildren: () => import('./features/home/home.module').then(m => m.HomeModule),
      },
      {
        path: 'dashboard',
        canMatch: [roleGuard],
        data: { roles: [ROLES.admin] },
        loadChildren: () => import('./features/dashboard/dashboard.module').then(m => m.DashboardModule),
      },
      {
        path: 'admin',
        canMatch: [roleGuard],
        data: { roles: [ROLES.admin] },
        loadChildren: () => import('./features/admin/admin.module').then(m => m.AdminModule),
      },
      {
        path: 'manager',
        canMatch: [roleGuard],
        data: { roles: [ROLES.manager] },
        loadChildren: () => import('./features/manager/manager.module').then(m => m.ManagerModule),
      },
      {
        path: 'cashier',
        canMatch: [roleGuard],
        data: { roles: [ROLES.cashier] },
        loadChildren: () => import('./features/cashier/cashier.module').then(m => m.CashierModule),
      },
    ],
  },
  { path: '**', redirectTo: 'home' },
];

@NgModule({
  imports: [RouterModule.forRoot(routes, { bindToComponentInputs: true })],
  exports: [RouterModule],
  providers: [{ provide: TitleStrategy, useExisting: AppTitleStrategy }],
})
export class AppRoutingModule {}
