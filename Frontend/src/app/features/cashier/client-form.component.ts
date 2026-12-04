import { Component, EventEmitter, Input, OnChanges, Output, inject } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { Client, ClientRequest } from '../../core/models/models';
import { AppValidators } from '../../shared/validators/app-validators';

let formSeq = 0;

/** Formulario de registro / actualización de clientes con las reglas del negocio. */
@Component({
  selector: 'app-client-form',
  standalone: false,
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <fieldset class="form-section">
        <legend class="form-section-title w-100">Datos personales</legend>
        <div class="row g-3">
          <div class="col-md-6">
            <label class="form-label" [for]="id + 'name'">Nombres<span class="req">*</span></label>
            <input class="form-control" [id]="id + 'name'" formControlName="name" maxlength="50" [class.is-invalid]="bad('name')" />
            <app-field-error [control]="form.controls.name" />
          </div>
          <div class="col-md-6">
            <label class="form-label" [for]="id + 'lastName'">Apellidos<span class="req">*</span></label>
            <input class="form-control" [id]="id + 'lastName'" formControlName="lastName" maxlength="50" [class.is-invalid]="bad('lastName')" />
            <app-field-error [control]="form.controls.lastName" />
          </div>
          <div class="col-md-6">
            <label class="form-label" [for]="id + 'identification'">Identificación<span class="req">*</span></label>
            <input class="form-control text-mono" [id]="id + 'identification'" formControlName="identification" maxlength="13" inputmode="numeric"
                   [class.is-invalid]="bad('identification')" />
            <div class="form-text">Cédula o RUC: solo números, 10 a 13 dígitos.</div>
            <app-field-error [control]="form.controls.identification" />
          </div>
        </div>
      </fieldset>
      <fieldset class="form-section">
        <legend class="form-section-title w-100">Contacto</legend>
        <div class="row g-3">
          <div class="col-md-7">
            <label class="form-label" [for]="id + 'email'">Correo electrónico<span class="req">*</span></label>
            <input class="form-control" [id]="id + 'email'" type="email" formControlName="email" maxlength="120" [class.is-invalid]="bad('email')" />
            <app-field-error [control]="form.controls.email" />
          </div>
          <div class="col-md-5">
            <label class="form-label" [for]="id + 'phone'">Teléfono<span class="req">*</span></label>
            <input class="form-control text-mono" [id]="id + 'phone'" formControlName="phoneNumber" maxlength="13" inputmode="numeric" placeholder="09XXXXXXXX"
                   [class.is-invalid]="bad('phoneNumber')" />
            <app-field-error [control]="form.controls.phoneNumber" />
          </div>
        </div>
      </fieldset>
      <fieldset class="form-section">
        <legend class="form-section-title w-100">Dirección</legend>
        <div class="row g-3">
          <div class="col-12">
            <div class="d-flex justify-content-between">
              <label class="form-label" [for]="id + 'address'">Dirección<span class="req">*</span></label>
              <span class="form-text mt-0">{{ form.controls.address.value.trim().length }}/100 · mínimo 20</span>
            </div>
            <input class="form-control" [id]="id + 'address'" formControlName="address" maxlength="100" [class.is-invalid]="bad('address')" />
            <app-field-error [control]="form.controls.address" />
          </div>
          <div class="col-12">
            <div class="d-flex justify-content-between">
              <label class="form-label" [for]="id + 'reference'">Referencia de la dirección<span class="req">*</span></label>
              <span class="form-text mt-0">{{ form.controls.referenceAddress.value.trim().length }}/100 · mínimo 20</span>
            </div>
            <input class="form-control" [id]="id + 'reference'" formControlName="referenceAddress" maxlength="100" [class.is-invalid]="bad('referenceAddress')" />
            <app-field-error [control]="form.controls.referenceAddress" />
          </div>
        </div>
      </fieldset>
      <div class="form-actions">
        <button type="button" class="btn btn-outline-secondary" (click)="cancelled.emit()">Cancelar</button>
        <button type="submit" class="btn btn-primary" [disabled]="busy">{{ client ? 'Guardar cambios' : 'Registrar cliente' }}</button>
      </div>
    </form>`,
})
export class ClientFormComponent implements OnChanges {
  @Input() client: Client | null = null;
  @Input() identification = '';
  @Input() busy = false;
  @Output() saved = new EventEmitter<ClientRequest>();
  @Output() cancelled = new EventEmitter<void>();
  /** Prefijo único para asociar etiquetas y campos (accesibilidad). */
  readonly id = `cf${++formSeq}-`;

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

  ngOnChanges(): void {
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
