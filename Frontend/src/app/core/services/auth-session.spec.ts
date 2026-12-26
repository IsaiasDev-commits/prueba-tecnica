import { HTTP_INTERCEPTORS, HttpClient, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthInterceptor, ErrorInterceptor } from '../interceptors/interceptors';
import { LoginResponse, User } from '../models/models';
import { AuthService } from './auth.service';
import { ToastService } from './toast.service';

const user = { userId: 1, username: 'admin2025', rolName: 'ADMINISTRADOR' } as User;
const session = (token: string, inMs = 15 * 60_000): LoginResponse =>
  ({ token, expiresAt: new Date(Date.now() + inMs).toISOString(), user });

describe('AuthService + AuthInterceptor (token en memoria y renovación con cookie)', () => {
  let auth: AuthService;
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    localStorage.setItem('ic.token', 'token-viejo-de-8-horas');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: HTTP_INTERCEPTORS, useClass: ErrorInterceptor, multi: true },
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  const login = (token = 'acceso-1', inMs?: number) => {
    auth.login('admin2025', 'x').subscribe();
    backend.expectOne('/api/auth/login').flush(session(token, inMs));
  };

  it('guarda el token solo en memoria y borra el de la versión anterior', () => {
    expect(localStorage.getItem('ic.token')).toBeNull();
    login();
    expect(auth.token).toBe('acceso-1');
    expect(Object.keys(localStorage).filter(k => k.startsWith('ic.'))).toEqual([]);

    http.get('/api/clients').subscribe();
    expect(backend.expectOne('/api/clients').request.headers.get('Authorization')).toBe('Bearer acceso-1');
  });

  it('con el token caducado renueva antes de enviar la petición', () => {
    login('acceso-1', 10_000); // dentro del margen de 30 s: se considera caducado
    http.get('/api/clients').subscribe();

    backend.expectOne('/api/auth/refresh').flush(session('acceso-2'));
    expect(backend.expectOne('/api/clients').request.headers.get('Authorization')).toBe('Bearer acceso-2');
  });

  it('ante 401 renueva una sola vez para todas las peticiones en curso y las reintenta', () => {
    login();
    const results: string[] = [];
    http.get<string>('/api/a').subscribe(r => results.push(r));
    http.get<string>('/api/b').subscribe(r => results.push(r));
    backend.expectOne('/api/a').flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne('/api/b').flush(null, { status: 401, statusText: 'Unauthorized' });

    backend.expectOne('/api/auth/refresh').flush(session('acceso-2')); // expectOne: una sola renovación
    const retryA = backend.expectOne('/api/a');
    expect(retryA.request.headers.get('Authorization')).toBe('Bearer acceso-2');
    retryA.flush('A');
    backend.expectOne('/api/b').flush('B');
    expect(results.sort()).toEqual(['A', 'B']);
  });

  it('si la renovación es rechazada, cierra la sesión y lleva al login', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const warning = vi.spyOn(TestBed.inject(ToastService), 'warning');
    login();
    let failed = false;
    http.get('/api/clients').subscribe({ error: () => (failed = true) });

    backend.expectOne('/api/clients').flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne('/api/auth/refresh').flush({ detail: 'La sesión ha finalizado.' }, { status: 401, statusText: 'Unauthorized' });

    expect(failed).toBe(true);
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.token).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/auth/login']);
    expect(warning).toHaveBeenCalledTimes(1);
  });

  it('un 401 repetido tras renovar no provoca otra renovación (sin bucles)', () => {
    login();
    let status = 0;
    http.get('/api/clients').subscribe({ error: e => (status = e.status) });
    backend.expectOne('/api/clients').flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne('/api/auth/refresh').flush(session('acceso-2'));
    backend.expectOne('/api/clients').flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(status).toBe(401);
    backend.expectNone('/api/auth/refresh');
  });

  it('entre pestañas la renovación espera el lock compartido (Web Locks)', async () => {
    const names: string[] = [];
    let release!: () => void;
    const held = new Promise<void>(r => (release = r));
    const fakeLocks = {
      request: async (name: string, work: () => Promise<unknown>) => { names.push(name); await held; return work(); },
    };
    Object.defineProperty(navigator, 'locks', { value: fakeLocks, configurable: true });
    try {
      const token = auth.restore();
      await Promise.resolve();
      backend.expectNone('/api/auth/refresh'); // otra pestaña tiene el lock: aún no se envía
      release();
      await new Promise(r => setTimeout(r));
      backend.expectOne('/api/auth/refresh').flush(session('acceso-1'));
      await token;
      expect(names).toEqual(['ic-auth-refresh']);
      expect(auth.token).toBe('acceso-1');
    } finally {
      delete (navigator as unknown as Record<string, unknown>)['locks'];
    }
  });

  it('al arrancar recupera la sesión desde la cookie, o sigue sin sesión si no la hay', async () => {
    const restored = auth.restore();
    backend.expectOne('/api/auth/refresh').flush(session('acceso-1'));
    await restored;
    expect(auth.user()).toEqual(user);

    auth.clearSession(false);
    const none = auth.restore();
    backend.expectOne('/api/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });
    await none;
    expect(auth.isAuthenticated()).toBe(false);
  });
});
