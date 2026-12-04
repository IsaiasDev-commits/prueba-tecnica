import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, finalize, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { LoginResponse, MenuItem, MessageResponse, RoleName, User } from '../models/models';
import { MenuApi } from './api.services';

const TOKEN_KEY = 'ic.token';
const USER_KEY = 'ic.user';
const EXPIRES_KEY = 'ic.expires';

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** Sesión del usuario: token JWT, datos del usuario y menú (cargado desde BD). */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private menuApi = inject(MenuApi);

  private readonly _user = signal<User | null>(this.restoreUser());
  private readonly _menu = signal<MenuItem[]>([]);

  readonly user = this._user.asReadonly();
  readonly menu = this._menu.asReadonly();
  readonly role = computed<RoleName | null>(() => this._user()?.rolName ?? null);

  get token(): string | null {
    const token = readStorage(TOKEN_KEY);
    const expires = readStorage(EXPIRES_KEY);
    if (!token || !expires || new Date(expires).getTime() <= Date.now()) return null;
    return token;
  }

  isAuthenticated(): boolean {
    return this.token !== null && this._user() !== null;
  }

  hasRole(roles: RoleName[]): boolean {
    const role = this.role();
    return role !== null && roles.includes(role);
  }

  login(username: string, password: string): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(`${environment.apiUrl}/auth/login`, { username, password }).pipe(
      tap(res => {
        localStorage.setItem(TOKEN_KEY, res.token);
        localStorage.setItem(EXPIRES_KEY, res.expiresAt);
        localStorage.setItem(USER_KEY, JSON.stringify(res.user));
        this._user.set(res.user);
        this._menu.set([]);
      }),
    );
  }

  loadMenu(): Observable<MenuItem[]> {
    return this.menuApi.get().pipe(tap(menu => this._menu.set(menu)));
  }

  refreshUser(user: User): void {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    this._user.set(user);
  }

  forgotPassword(email: string): Observable<MessageResponse> {
    return this.http.post<MessageResponse>(`${environment.apiUrl}/auth/forgot-password`, { email });
  }

  resetPassword(token: string, newPassword: string): Observable<MessageResponse> {
    return this.http.post<MessageResponse>(`${environment.apiUrl}/auth/reset-password`, { token, newPassword });
  }

  /** Cierra la sesión en el servidor (si aún es válida) y limpia el estado local. */
  logout(): void {
    if (this.token) {
      this.http.post(`${environment.apiUrl}/auth/logout`, {}).pipe(finalize(() => this.clearSession())).subscribe({ error: () => {} });
    } else {
      this.clearSession();
    }
  }

  /** Limpia la sesión local sin llamar al servidor (sesión expirada o invalidada). */
  clearSession(redirect = true): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(EXPIRES_KEY);
    localStorage.removeItem(USER_KEY);
    this._user.set(null);
    this._menu.set([]);
    if (redirect) this.router.navigate(['/auth/login']);
  }

  private restoreUser(): User | null {
    const raw = readStorage(USER_KEY);
    if (!raw || !this.token) return null;
    try { return JSON.parse(raw) as User; } catch { return null; }
  }
}

export type ToastType = 'success' | 'danger' | 'warning' | 'info';
export interface Toast { id: number; type: ToastType; title: string; message: string; details?: string[]; }

@Injectable({ providedIn: 'root' })
export class ToastService {
  private seq = 0;
  readonly toasts = signal<Toast[]>([]);

  success(message: string, title = 'Operación exitosa'): void { this.show('success', title, message); }
  error(message: string, details: string[] = [], title = 'Error'): void { this.show('danger', title, message, details, 8000); }
  warning(message: string, title = 'Atención'): void { this.show('warning', title, message); }
  info(message: string, title = 'Información'): void { this.show('info', title, message); }

  dismiss(id: number): void { this.toasts.update(list => list.filter(t => t.id !== id)); }

  private show(type: ToastType, title: string, message: string, details: string[] = [], timeout = 5000): void {
    const id = ++this.seq;
    // Se muestran como máximo las 4 notificaciones más recientes para no cubrir la interfaz.
    this.toasts.update(list => [...list, { id, type, title, message, details }].slice(-4));
    setTimeout(() => this.dismiss(id), timeout);
  }
}

/** Contador de peticiones en curso para el indicador de carga global. */
@Injectable({ providedIn: 'root' })
export class LoadingService {
  private readonly pending = signal(0);
  readonly loading = computed(() => this.pending() > 0);
  start(): void { this.pending.update(n => n + 1); }
  stop(): void { this.pending.update(n => Math.max(0, n - 1)); }
}
