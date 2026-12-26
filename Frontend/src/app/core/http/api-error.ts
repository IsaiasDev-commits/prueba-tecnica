import { HttpErrorResponse } from '@angular/common/http';

/** Error de la API en formato Problem Details (RFC 9457) con las extensiones de InternetCash. */
export interface ApiProblem {
  status: number;
  title?: string;
  /** Mensaje para el usuario (en español). */
  detail?: string;
  /** Código estable: validation_failed, business_rule_violated, not_found, conflict, forbidden, unauthorized… */
  code?: string;
  /** Errores por campo en las validaciones. */
  errors?: Record<string, string[]> | null;
  /** Id para localizar la petición en los logs del servidor. */
  correlationId?: string;
}

/** El cuerpo de un error HTTP si es un Problem Details de la API; si no, null. */
export function apiProblem(error: unknown): ApiProblem | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const body = error.error as Partial<ApiProblem> | null;
  return body && typeof body === 'object' && typeof body.status === 'number' ? (body as ApiProblem) : null;
}

/** Mensaje para el usuario de un error de la API, o null si la respuesta no lo trae. */
export function apiErrorMessage(error: unknown): string | null {
  return apiProblem(error)?.detail ?? null;
}
