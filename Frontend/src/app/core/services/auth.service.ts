import { HttpClient, HttpContext, HttpContextToken } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, defer, finalize, firstValueFrom, from, map, shareReplay, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { LoginResponse, MenuItem, MessageResponse, RoleName, User } from '../models/models';
import { MenuApi } from '../api/menu.api';

/** Petición de sesión que no debe reintentarse ni refrescarse (evita bucles en el interceptor). */
export const AUTH_REQUEST = new HttpContextToken<boolean>(() => false);

/** Claves de la versión anterior (token de 8 h en localStorage); se borran al arrancar. */
const LEGACY_KEYS = ['ic.token', 'ic.user', 'ic.expires'];
/** Margen para renovar antes de que el token caduque en pleno viaje. */
const EXPIRY_MARGIN_MS = 30_000;
const REFRESH_LOCK = 'ic-auth-refresh';

interface AccessToken { value: string; expiresAt: number; }

/**
 * Sesión del usuario. El token de acceso (15 min) vive solo en memoria: un XSS no puede leerlo de
 * localStorage. La sesión se renueva con la cookie HttpOnly de refresco, que JavaScript no ve.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private menuApi = inject(MenuApi);

  private readonly _user = signal<User | null>(null);
  private readonly _menu = signal<MenuItem[]>([]);
  private accessToken: AccessToken | null = null;
  private refreshing$: Observable<string> | null = null;

  readonly user = this._user.asReadonly();
  readonly menu = this._menu.asReadonly();
  readonly role = computed<RoleName | null>(() => this._user()?.rolName ?? null);

  constructor() {
    try { LEGACY_KEYS.forEach(k => localStorage.removeItem(k)); } catch { /* almacenamiento no disponible */ }
  }

  /** Token de acceso vigente, o null si caducó (o va a caducar): entonces hay que renovarlo. */
  get token(): string | null {
    const t = this.accessToken;
    return t && t.expiresAt - EXPIRY_MARGIN_MS > Date.now() ? t.value : null;
  }

  /** Hay sesión (el token puede necesitar renovación, que el interceptor hace sola). */
  isAuthenticated(): boolean {
    return this._user() !== null;
  }

  hasRole(roles: RoleName[]): boolean {
    const role = this.role();
    return role !== null && roles.includes(role);
  }

  login(username: string, password: string): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(`${environment.apiUrl}/auth/login`, { username, password }, { context: authContext() }).pipe(
      tap(res => {
        this.start(res);
        this._menu.set([]);
      }),
    );
  }

  /**
   * Renueva el token de acceso con la cookie de refresco. Las llamadas simultáneas comparten una sola petición,
   * y entre pestañas se serializan (Web Locks): cada una usa la cookie ya rotada por la anterior.
   */
  refresh(): Observable<string> {
    const request$ = this.http.post<LoginResponse>(`${environment.apiUrl}/auth/refresh`, {}, { context: authContext() });
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    const serialized$ = locks
      // request() resuelve con lo que resuelve el callback; el tipo de lib.dom no lo aplana.
      ? defer(() => from(locks.request(REFRESH_LOCK, () => firstValueFrom(request$)) as unknown as Promise<LoginResponse>))
      : request$;
    this.refreshing$ ??= serialized$.pipe(
      tap(res => this.start(res)),
      map(res => res.token),
      finalize(() => (this.refreshing$ = null)),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.refreshing$;
  }

  /** Al arrancar: recupera la sesión desde la cookie, si la hay. Nunca falla. */
  restore(): Promise<void> {
    return firstValueFrom(this.refresh()).then(() => undefined, () => undefined);
  }

  loadMenu(): Observable<MenuItem[]> {
    return this.menuApi.get().pipe(tap(menu => this._menu.set(menu)));
  }

  refreshUser(user: User): void {
    this._user.set(user);
  }

  forgotPassword(email: string): Observable<MessageResponse> {
    return this.http.post<MessageResponse>(`${environment.apiUrl}/auth/forgot-password`, { email });
  }

  resetPassword(token: string, newPassword: string): Observable<MessageResponse> {
    return this.http.post<MessageResponse>(`${environment.apiUrl}/auth/reset-password`, { token, newPassword });
  }

  /** Cierra la sesión en el servidor (que también borra la cookie) y limpia el estado local. */
  logout(): void {
    if (this.isAuthenticated()) {
      this.http.post(`${environment.apiUrl}/auth/logout`, {}).pipe(finalize(() => this.clearSession())).subscribe({ error: () => {} });
    } else {
      this.clearSession();
    }
  }

  /** Limpia la sesión local sin llamar al servidor (sesión expirada o invalidada). */
  clearSession(redirect = true): void {
    this.accessToken = null;
    this._user.set(null);
    this._menu.set([]);
    if (redirect) this.router.navigate(['/auth/login']);
  }

  private start(res: LoginResponse): void {
    this.accessToken = { value: res.token, expiresAt: new Date(res.expiresAt).getTime() };
    this._user.set(res.user);
  }
}

function authContext(): HttpContext {
  return new HttpContext().set(AUTH_REQUEST, true);
}
