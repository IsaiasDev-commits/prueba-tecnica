import { HttpErrorResponse } from '@angular/common/http';
import { apiErrorMessage, apiProblem } from './api-error';

describe('apiProblem', () => {
  it('lee detail, code, errores por campo y correlationId de un Problem Details', () => {
    const error = new HttpErrorResponse({
      status: 400,
      error: { status: 400, title: 'Solicitud inválida', detail: 'Existen errores de validación.', code: 'validation_failed',
        errors: { username: ['Obligatorio.'] }, correlationId: 'abc-1' },
    });
    expect(apiErrorMessage(error)).toBe('Existen errores de validación.');
    expect(apiProblem(error)?.code).toBe('validation_failed');
    expect(apiProblem(error)?.errors).toEqual({ username: ['Obligatorio.'] });
    expect(apiProblem(error)?.correlationId).toBe('abc-1');
  });

  it('devuelve null para respuestas que no son de la API (proxy, red, HTML)', () => {
    expect(apiProblem(new HttpErrorResponse({ status: 502, error: '<html>Bad gateway</html>' }))).toBeNull();
    expect(apiErrorMessage(new HttpErrorResponse({ status: 0, error: new ProgressEvent('error') }))).toBeNull();
    expect(apiErrorMessage(new Error('x'))).toBeNull();
  });
});
