import { Routes } from '@angular/router';
import { ForgotPasswordComponent } from './forgot-password/forgot-password.component';
import { LoginComponent } from './login/login.component';
import { ResetPasswordComponent } from './reset-password/reset-password.component';

/** Acceso: inicio de sesión y recuperación de contraseña. Rutas cargadas de forma diferida desde app.routes.ts. */
export const AUTH_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  { path: 'login', component: LoginComponent, title: 'Iniciar sesión' },
  { path: 'forgot-password', component: ForgotPasswordComponent, title: 'Recuperar contraseña' },
  { path: 'reset-password', component: ResetPasswordComponent, title: 'Restablecer contraseña' },
];
