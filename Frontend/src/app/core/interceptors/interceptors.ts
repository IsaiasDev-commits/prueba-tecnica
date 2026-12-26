import { HttpContextToken, HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, finalize, switchMap, throwError } from 'rxjs';
import { apiProblem } from '../http/api-error';
import { AUTH_REQUEST, AuthService } from '../services/auth.service';
import { LoadingService } from '../services/loading.service';
import { ToastService } from '../services/toast.service';

/** Permite omitir el overlay de carga en peticiones en segundo plano (refrescos automáticos). */
export const SKIP_LOADING = new HttpContextToken<boolean>(() => false);
/** Permite que el componente maneje el error sin mostrar el toast genérico. */
export const SKIP_ERROR_TOAST = new HttpContextToken<boolean>(() => false);

function requestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/**
 * Adjunta el token de acceso y las cabeceras comunes. Si el token caducó, lo renueva antes de enviar; si la API
 * responde 401, renueva y reintenta una sola vez. Si la renovación es rechazada, la sesión terminó.
 */
@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  private auth = inject(AuthService);
  private toast = inject(ToastService);

  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    const send = (token: string | null) => {
      let headers = req.headers
        .set('Accept', 'application/json')
        .set('Accept-Language', 'es-EC')
        .set('X-Request-Id', requestId());
      if (token) headers = headers.set('Authorization', `Bearer ${token}`);
      return next.handle(req.clone({ headers }));
    };
    if (req.context.get(AUTH_REQUEST) || !this.auth.isAuthenticated()) return send(this.auth.token);

    const token = this.auth.token;
    const first = token ? send(token) : this.refreshThen(send);
    return first.pipe(
      catchError((error: unknown) =>
        token && error instanceof HttpErrorResponse && error.status === 401 ? this.refreshThen(send) : throwError(() => error)),
    );
  }

  private refreshThen(send: (token: string) => Observable<HttpEvent<unknown>>): Observable<HttpEvent<unknown>> {
    return this.auth.refresh().pipe(
      catchError((error: unknown) => {
        // 401/403: la sesión terminó (cerrada, caducada o revocada). Otros errores (red) se informan tal cual.
        if (error instanceof HttpErrorResponse && (error.status === 401 || error.status === 403)) {
          this.auth.clearSession();
          this.toast.warning('Su sesión ha finalizado. Ingrese nuevamente.');
        }
        return throwError(() => error);
      }),
      switchMap(send),
    );
  }
}

/** Muestra el indicador de carga mientras existan peticiones en curso. */
@Injectable()
export class LoadingInterceptor implements HttpInterceptor {
  private loading = inject(LoadingService);

  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (req.context.get(SKIP_LOADING)) return next.handle(req);
    this.loading.start();
    return next.handle(req).pipe(finalize(() => this.loading.stop()));
  }
}

/** Traduce errores HTTP a mensajes para el usuario (los 401 los gestiona AuthInterceptor). */
@Injectable()
export class ErrorInterceptor implements HttpInterceptor {
  private toast = inject(ToastService);

  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    return next.handle(req).pipe(
      catchError((error: HttpErrorResponse) => {
        const problem = apiProblem(error);
        const message = problem?.detail ?? this.defaultMessage(error.status);
        const details = problem?.errors ? Object.values(problem.errors).flat() : [];
        // En errores del servidor se muestra la referencia para que soporte localice la petición en los logs.
        if (error.status >= 500 && problem?.correlationId) details.push(`Referencia: ${problem.correlationId}`);
        // Los 401 los resuelve AuthInterceptor (renovar o terminar la sesión); el login y la renovación
        // muestran o silencian sus propios errores.
        if (error.status !== 401 && !req.context.get(AUTH_REQUEST) && !req.context.get(SKIP_ERROR_TOAST)) {
          // El login muestra el error en su propio cuadro del formulario: sin notificación duplicada.
          this.toast.error(message, details);
        }
        return throwError(() => error);
      }),
    );
  }

  private defaultMessage(status: number): string {
    switch (status) {
      case 0: return 'No se pudo conectar con el servidor.';
      case 403: return 'No tiene permisos para realizar esta acción.';
      case 404: return 'Recurso no encontrado.';
      default: return 'Ocurrió un error inesperado.';
    }
  }
}
