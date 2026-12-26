import { FormControl, FormGroup, Validators } from '@angular/forms';
import { AppValidators, ERROR_MESSAGES } from './app-validators';

const valid = (validator: (c: FormControl) => unknown, value: string) => validator(new FormControl(value)) === null;

describe('AppValidators (espejo de reglas del backend)', () => {
  it('username: 8-20, letras y al menos un número, sin especiales', () => {
    expect(valid(AppValidators.username, 'usuario01')).toBe(true);
    expect(valid(AppValidators.username, 'abc1234')).toBe(false);
    expect(valid(AppValidators.username, 'sinnumeros')).toBe(false);
    expect(valid(AppValidators.username, '12345678')).toBe(false);
    expect(valid(AppValidators.username, 'usuario_01')).toBe(false);
    expect(valid(AppValidators.username, 'a1234567890123456789x')).toBe(false);
  });

  it('password: 8-30, al menos un número y una mayúscula', () => {
    expect(valid(AppValidators.password, 'Password1')).toBe(true);
    expect(valid(AppValidators.password, 'password1')).toBe(false);
    expect(valid(AppValidators.password, 'Password')).toBe(false);
    expect(valid(AppValidators.password, 'Pass1')).toBe(false);
  });

  it('identificación: solo números, 10 a 13 dígitos', () => {
    expect(valid(AppValidators.identification, '0912345678')).toBe(true);
    expect(valid(AppValidators.identification, '0912345678001')).toBe(true);
    expect(valid(AppValidators.identification, '091234567')).toBe(false);
    expect(valid(AppValidators.identification, '09123A5678')).toBe(false);
  });

  it('teléfono: inicia con 09, solo números, mínimo 10 dígitos', () => {
    expect(valid(AppValidators.phone, '0991234567')).toBe(true);
    expect(valid(AppValidators.phone, '0891234567')).toBe(false);
    expect(valid(AppValidators.phone, '099123456')).toBe(false);
  });

  it('dirección: entre 20 y 100 caracteres', () => {
    const v = AppValidators.trimmedLength(20, 100);
    expect(v(new FormControl('Av. Principal 123 y Secundaria'))).toBeNull();
    expect(v(new FormControl('corta'))).not.toBeNull();
    expect(v(new FormControl('x'.repeat(101)))).not.toBeNull();
  });

  it('prefijo de tipo de atención: 2 letras mayúsculas', () => {
    expect(valid(AppValidators.attentionType, 'AC')).toBe(true);
    expect(valid(AppValidators.attentionType, 'ac')).toBe(false);
    expect(valid(AppValidators.attentionType, 'A1')).toBe(false);
  });

  it('requiredTrim rechaza solo espacios y matches compara contraseñas', () => {
    expect(AppValidators.requiredTrim(new FormControl('   '))).toEqual({ required: true });
    const group = new FormGroup({ a: new FormControl('Clave2025'), b: new FormControl('Clave2026', AppValidators.matches('a')) });
    group.controls.b.updateValueAndValidity();
    expect(group.controls.b.errors).toEqual({ matches: true });
  });
});

describe('ERROR_MESSAGES', () => {
  const message = (control: FormControl) => Object.entries(control.errors ?? {}).map(([k, v]) => ERROR_MESSAGES[k](v));

  it('usa los datos que adjuntan los validadores de Angular', () => {
    expect(message(new FormControl('abc', Validators.minLength(8)))).toEqual(['Debe tener al menos 8 caracteres.']);
    expect(message(new FormControl('x'.repeat(51), Validators.maxLength(50)))).toEqual(['No puede superar 50 caracteres.']);
    expect(message(new FormControl(0, Validators.min(1)))).toEqual(['El valor mínimo es 1.']);
  });

  it('el error de servidor muestra el texto de la API', () => {
    expect(ERROR_MESSAGES['server']('La identificación ya existe.')).toBe('La identificación ya existe.');
  });
});
