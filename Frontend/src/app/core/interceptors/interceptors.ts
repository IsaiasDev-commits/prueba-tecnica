import { HttpContextToken, HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, finalize, throwError } from 'rxjs';
import { ApiError } from '../models/models';
import { AuthService, LoadingService, ToastService } from '../services/core.services';

/** Permite omitir el overlay de carga en peticiones en segundo plano (refrescos automáticos). */
export const SKIP_LOADING = new HttpContextToken<boolean>(() => false);
/** Permite que el componente maneje el error sin mostrar el toast genérico. */
export const SKIP_ERROR_TOAST = new HttpContextToken<boolean>(() => false);

function requestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** Adjunta el JWT y las cabeceras necesarias a todas las peticiones de la API. */
@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  private auth = inject(AuthService);

  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    let headers = req.headers
      .set('Accept', 'application/json')
      .set('Accept-Language', 'es-EC')
      .set('X-Request-Id', requestId());
    const token = this.auth.token;
    if (token) headers = headers.set('Authorization', `Bearer ${token}`);
    return next.handle(req.clone({ headers }));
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

/** Traduce errores HTTP a mensajes para el usuario y gestiona la sesión expirada. */
@Injectable()
export class ErrorInterceptor implements HttpInterceptor {
  private auth = inject(AuthService);
  private toast = inject(ToastService);

  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    return next.handle(req).pipe(
      catchError((error: HttpErrorResponse) => {
        const api = error.error as ApiError | null;
        const message = api?.message ?? this.defaultMessage(error.status);
        const details = api?.errors ? Object.values(api.errors).flat() : [];
        const isLogin = req.url.endsWith('/auth/login');

        if (error.status === 401 && !isLogin) {
          this.auth.clearSession();
          this.toast.warning('Su sesión ha finalizado. Ingrese nuevamente.');
        } else if (!req.context.get(SKIP_ERROR_TOAST)) {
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
