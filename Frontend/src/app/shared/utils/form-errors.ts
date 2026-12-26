import { HttpErrorResponse } from '@angular/common/http';
import { FormGroup } from '@angular/forms';
import { apiProblem } from '../../core/http/api-error';

/**
 * Aplica los errores de validación del backend (campo → mensajes) a los controles del formulario.
 * Acepta cualquier error (p. ej. el de `submission()`): si no es una respuesta HTTP con errores por campo, no hace nada.
 */
export function applyServerErrors(form: FormGroup, error: unknown): void {
  if (!(error instanceof HttpErrorResponse)) return;
  const errors = apiProblem(error)?.errors;
  if (!errors) return;
  for (const [field, messages] of Object.entries(errors)) {
    const control = form.get(field.charAt(0).toLowerCase() + field.slice(1));
    if (control) {
      control.setErrors({ ...(control.errors ?? {}), server: messages.join(' ') });
      control.markAsTouched();
    }
  }
}
