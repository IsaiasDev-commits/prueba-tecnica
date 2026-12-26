import { Component, Input } from '@angular/core';
import { AbstractControl } from '@angular/forms';
import { ERROR_MESSAGES } from '../../validators/app-validators';
import { IconComponent } from '../icon/icon.component';

/** Muestra los mensajes de validación de un control cuando fue tocado. */
@Component({
  selector: 'app-field-error',
  templateUrl: './field-error.component.html',
  imports: [IconComponent],
})
export class FieldErrorComponent {
  @Input() control: AbstractControl | null = null;

  get messages(): string[] {
    const errors = this.control?.errors ?? {};
    return Object.entries(errors).map(([key, value]) => (ERROR_MESSAGES[key] ? ERROR_MESSAGES[key](value) : 'Valor inválido.'));
  }
}
