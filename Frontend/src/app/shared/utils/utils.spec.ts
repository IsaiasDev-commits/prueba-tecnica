import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, FormGroup } from '@angular/forms';
import { isoDate } from './dates';
import { applyServerErrors } from './form-errors';
import { initials } from './text';
import { uniqueId } from './unique-id';

describe('utilidades compartidas', () => {
  it('isoDate usa la fecha local, no la UTC', () => {
    // 23:30 locales siguen siendo el mismo día aunque en UTC ya sea el siguiente (o el anterior).
    expect(isoDate(new Date(2026, 11, 12, 23, 30))).toBe('2026-12-12');
    expect(isoDate(new Date(2026, 0, 1, 0, 5))).toBe('2026-01-01');
  });

  it('isoDate convierte una marca UTC de la API al día local', () => {
    const utc = new Date(2026, 11, 12, 10, 0).toISOString();
    expect(isoDate(new Date(utc))).toBe('2026-12-12');
  });

  it('initials toma como máximo dos palabras e ignora espacios repetidos', () => {
    expect(initials('ana maría  pérez')).toBe('AM');
    expect(initials('  luis ')).toBe('L');
    expect(initials('')).toBe('');
  });

  it('uniqueId no repite identificadores', () => {
    const ids = new Set(Array.from({ length: 50 }, () => uniqueId('x')));
    expect(ids.size).toBe(50);
  });

  it('applyServerErrors marca los campos del formulario con los mensajes del backend (PascalCase o camelCase)', () => {
    const form = new FormGroup({ email: new FormControl(''), userName: new FormControl('') });
    const error = new HttpErrorResponse({
      status: 400,
      error: { status: 400, message: 'Existen errores de validación.', errors: { Email: ['Correo inválido.'], userName: ['Ya existe.', 'Muy corto.'] } },
    });
    applyServerErrors(form, error);
    expect(form.controls.email.errors?.['server']).toBe('Correo inválido.');
    expect(form.controls.userName.errors?.['server']).toBe('Ya existe. Muy corto.');
    expect(form.controls.email.touched).toBe(true);
  });
});
