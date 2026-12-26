import { Routes } from '@angular/router';
import { WelcomeComponent } from './welcome/welcome.component';

/** Página de inicio de todos los roles. Rutas cargadas de forma diferida desde app.routes.ts. */
export const HOME_ROUTES: Routes = [
  { path: '', component: WelcomeComponent, title: 'Inicio' },
];
