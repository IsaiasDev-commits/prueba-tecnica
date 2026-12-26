import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { Client, ClientRequest } from '../../../core/models/models';
import { uniqueId } from '../../../shared/utils/unique-id';
import { AppValidators } from '../../../shared/validators/app-validators';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';

/** Formulario de registro / actualización de clientes con las reglas del negocio. */
@Component({
  selector: 'app-client-form',
  templateUrl: './client-form.component.html',
  imports: [ReactiveFormsModule, FieldErrorComponent],
})
export class ClientFormComponent implements OnChanges {
  @Input() client: Client | null = null;
  @Input() identification = '';
  @Input() busy = false;
  @Output() saved = new EventEmitter<ClientRequest>();
  @Output() cancelled = new EventEmitter<void>();
  /** Prefijo único para asociar etiquetas y campos (accesibilidad). */
  readonly id = `${uniqueId('cf')}-`;

  private fb = inject(FormBuilder);
  form = this.fb.nonNullable.group({
    name: ['', [AppValidators.requiredTrim, Validators.maxLength(50)]],
    lastName: ['', [AppValidators.requiredTrim, Validators.maxLength(50)]],
    identification: ['', [Validators.required, AppValidators.identification]],
    email: ['', [Validators.required, AppValidators.email, Validators.maxLength(120)]],
    phoneNumber: ['', [Validators.required, AppValidators.phone]],
    address: ['', [AppValidators.requiredTrim, AppValidators.trimmedLength(20, 100)]],
    referenceAddress: ['', [AppValidators.requiredTrim, AppValidators.trimmedLength(20, 100)]],
  });

  /** Solo un cambio de cliente o de identificación reinicia el formulario: `busy` cambia en cada envío y no debe borrar lo escrito. */
  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['client'] && !changes['identification']) return;
    this.form.reset();
    if (this.client) {
      const { name, lastName, identification, email, phoneNumber, address, referenceAddress } = this.client;
      this.form.setValue({ name, lastName, identification, email, phoneNumber, address, referenceAddress });
    } else if (this.identification) {
      this.form.patchValue({ identification: this.identification });
    }
  }

  bad(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || c.dirty);
  }

  submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.saved.emit({
      name: v.name.trim(), lastName: v.lastName.trim(), identification: v.identification.trim(), email: v.email.trim(),
      phoneNumber: v.phoneNumber.trim(), address: v.address.trim(), referenceAddress: v.referenceAddress.trim(),
    });
  }
}
