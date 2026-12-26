import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/** Reglas de validación espejo de las del backend (Domain/Rules). */
export const PATTERNS = {
  username: /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{8,20}$/,
  password: /^(?=.*\d)(?=.*[A-Z]).{8,30}$/,
  identification: /^\d{10,13}$/,
  phone: /^09\d{8,11}$/,
  email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/,
  attentionType: /^[A-Z]{2}$/,
};

function patternValidator(pattern: RegExp, key: string): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = (control.value ?? '').toString();
    if (value === '') return null; // "required" se valida aparte
    return pattern.test(value) ? null : { [key]: true };
  };
}

export class AppValidators {
  static username = patternValidator(PATTERNS.username, 'username');
  static password = patternValidator(PATTERNS.password, 'password');
  static identification = patternValidator(PATTERNS.identification, 'identification');
  static phone = patternValidator(PATTERNS.phone, 'phone');
  static email = patternValidator(PATTERNS.email, 'email');
  static attentionType = patternValidator(PATTERNS.attentionType, 'attentionType');

  /** Longitud (sin espacios al inicio/fin) entre min y max. */
  static trimmedLength(min: number, max: number): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const value = (control.value ?? '').toString().trim();
      if (value === '') return null;
      return value.length < min || value.length > max ? { trimmedLength: { min, max, actual: value.length } } : null;
    };
  }

  /** Campo obligatorio que no acepta solo espacios. */
  static requiredTrim(control: AbstractControl): ValidationErrors | null {
    return (control.value ?? '').toString().trim() === '' ? { required: true } : null;
  }

  /** El control debe coincidir con otro control del mismo grupo. */
  static matches(otherControl: string): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const other = control.parent?.get(otherControl);
      if (!other || control.value === '' || control.value === null) return null;
      return control.value === other.value ? null : { matches: true };
    };
  }
}

/** Datos que adjuntan los validadores a su error (los de Angular y los propios de AppValidators). */
export interface ValidationErrorDetail { requiredLength?: number; min?: number; max?: number; actual?: number }

/** Mensajes en español para cada tipo de error. El error `server` lleva directamente el texto devuelto por la API. */
export const ERROR_MESSAGES: Record<string, (error: ValidationErrorDetail | string) => string> = {
  required: () => 'Este campo es obligatorio.',
  email: () => 'Ingrese un correo válido.',
  minlength: e => `Debe tener al menos ${detail(e).requiredLength} caracteres.`,
  maxlength: e => `No puede superar ${detail(e).requiredLength} caracteres.`,
  min: e => `El valor mínimo es ${detail(e).min}.`,
  max: e => `El valor máximo es ${detail(e).max}.`,
  username: () => 'Entre 8 y 20 caracteres, con letras y al menos un número, sin caracteres especiales.',
  password: () => 'Entre 8 y 30 caracteres, con al menos un número y una letra mayúscula.',
  identification: () => 'Solo números, entre 10 y 13 dígitos.',
  phone: () => 'Solo números, debe iniciar con 09 y tener al menos 10 dígitos.',
  attentionType: () => 'Debe ser de 2 letras mayúsculas.',
  trimmedLength: e => `Debe tener entre ${detail(e).min} y ${detail(e).max} caracteres (actual: ${detail(e).actual}).`,
  matches: () => 'Las contraseñas no coinciden.',
  server: e => (typeof e === 'string' ? e : 'Valor inválido.'),
};

function detail(e: ValidationErrorDetail | string): ValidationErrorDetail {
  return typeof e === 'string' ? {} : e;
}
