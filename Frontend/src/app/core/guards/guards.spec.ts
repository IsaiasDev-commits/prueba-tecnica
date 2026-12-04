import { TestBed } from '@angular/core/testing';
import { Route, Router, UrlTree, provideRouter } from '@angular/router';
import { RoleName } from '../models/models';
import { AuthService } from '../services/core.services';
import { roleGuard } from './guards';

class FakeAuth {
  authenticated = true;
  role: RoleName = 'CAJERO';
  isAuthenticated() { return this.authenticated; }
  hasRole(roles: RoleName[]) { return roles.includes(this.role); }
}

describe('roleGuard (protección de rutas por rol)', () => {
  let auth: FakeAuth;

  beforeEach(() => {
    auth = new FakeAuth();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthService, useValue: auth }] });
  });

  const run = (roles: RoleName[]) =>
    TestBed.runInInjectionContext(() => roleGuard({ path: 'x', data: { roles } } as Route, []));

  it('permite el acceso cuando el rol coincide', () => {
    expect(run(['CAJERO'])).toBe(true);
  });

  it('redirige a /home cuando el rol no coincide', () => {
    const result = run(['ADMINISTRADOR']) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/home');
  });

  it('redirige al login sin sesión', () => {
    auth.authenticated = false;
    const result = run(['CAJERO']) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/auth/login');
  });
});
