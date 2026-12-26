import { HttpEvent, HttpHandler, HttpInterceptor, HttpRequest, HttpResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';

/**
 * La API registra todas las fechas en UTC, pero las serializa sin designador de zona
 * (p. ej. "2026-12-04T02:59:00"), por lo que el navegador las interpretaría como hora local.
 * Se marcan como UTC ("...Z") para que se muestren y agrupen en la hora local del usuario.
 * Las fechas sin hora (DateOnly, p. ej. "2026-12-03") y las que ya incluyen zona no se modifican.
 * Solo se aplica a respuestas JSON: las descargas (Blob) pasan intactas.
 */
const UTC_WITHOUT_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,7})?)?$/;

export function markUtcDates<T>(value: T): T {
  if (typeof value === 'string') return (UTC_WITHOUT_ZONE.test(value) ? `${value}Z` : value) as T;
  if (Array.isArray(value)) return value.map(v => markUtcDates(v)) as T;
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = markUtcDates(v);
    return out as T;
  }
  return value;
}

@Injectable()
export class UtcDatesInterceptor implements HttpInterceptor {
  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    // Solo JSON: un Blob o un ArrayBuffer también son objetos, y recorrerlos los convertiría en `{}` (descargas vacías).
    if (req.responseType !== 'json') return next.handle(req);
    return next.handle(req).pipe(
      map(event => event instanceof HttpResponse && event.body && typeof event.body === 'object'
        ? event.clone({ body: markUtcDates(event.body) })
        : event),
    );
  }
}
