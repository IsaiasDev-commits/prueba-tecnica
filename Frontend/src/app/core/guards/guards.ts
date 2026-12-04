import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Route, Router } from '@angular/router';
import { RoleName } from '../models/models';
import { AuthService } from '../services/core.services';

/** Exige sesión iniciada. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (auth.isAuthenticated()) return true;
  auth.clearSession(false);
  return inject(Router).createUrlTree(['/auth/login'], { queryParams: { returnUrl: state.url } });
};

/**
 * Exige uno de los roles indicados en `data.roles`. Se usa como canMatch para que el módulo
 * lazy ni siquiera se descargue si el usuario no tiene permiso.
 */
export const roleGuard: CanMatchFn = (route: Route) => {
  const auth = inject(AuthService);
  const roles = (route.data?.['roles'] ?? []) as RoleName[];
  if (!auth.isAuthenticated()) return inject(Router).createUrlTree(['/auth/login']);
  return roles.length === 0 || auth.hasRole(roles) ? true : inject(Router).createUrlTree(['/home']);
};

/** Evita entrar al login si ya hay sesión. */
export const guestGuard: CanMatchFn = () => {
  const auth = inject(AuthService);
  return auth.isAuthenticated() ? inject(Router).createUrlTree(['/home']) : true;
};
