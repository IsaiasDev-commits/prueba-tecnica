import { Component, EventEmitter, Input, OnChanges, Output, inject } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { Client, ClientRequest } from '../../core/models/models';
import { AppValidators } from '../../shared/validators/app-validators';

/** Formulario de registro / actualización de clientes con las reglas del negocio. */
@Component({
  selector: 'app-client-form',
  standalone: false,
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <div class="row g-3">
        <div class="col-md-6">
          <label class="form-label">Nombres *</label>
          <input class="form-control" formControlName="name" maxlength="50" [class.is-invalid]="bad('name')" />
          <app-field-error [control]="form.controls.name" />
        </div>
        <div class="col-md-6">
          <label class="form-label">Apellidos *</label>
          <input class="form-control" formControlName="lastName" maxlength="50" [class.is-invalid]="bad('lastName')" />
          <app-field-error [control]="form.controls.lastName" />
        </div>
        <div class="col-md-6">
          <label class="form-label">Identificación *</label>
          <input class="form-control" formControlName="identification" maxlength="13" inputmode="numeric" [class.is-invalid]="bad('identification')" />
          <app-field-error [control]="form.controls.identification" />
        </div>
        <div class="col-md-6">
          <label class="form-label">Teléfono *</label>
          <input class="form-control" formControlName="phoneNumber" maxlength="13" inputmode="numeric" placeholder="09XXXXXXXX" [class.is-invalid]="bad('phoneNumber')" />
          <app-field-error [control]="form.controls.phoneNumber" />
        </div>
        <div class="col-12">
          <label class="form-label">Correo *</label>
          <input class="form-control" type="email" formControlName="email" maxlength="120" [class.is-invalid]="bad('email')" />
          <app-field-error [control]="form.controls.email" />
        </div>
        <div class="col-12">
          <label class="form-label">Dirección * <span class="text-muted small">({{ form.controls.address.value.trim().length }}/100, mín. 20)</span></label>
          <input class="form-control" formControlName="address" maxlength="100" [class.is-invalid]="bad('address')" />
          <app-field-error [control]="form.controls.address" />
        </div>
        <div class="col-12">
          <label class="form-label">Referencia de la dirección * <span class="text-muted small">({{ form.controls.referenceAddress.value.trim().length }}/100, mín. 20)</span></label>
          <input class="form-control" formControlName="referenceAddress" maxlength="100" [class.is-invalid]="bad('referenceAddress')" />
          <app-field-error [control]="form.controls.referenceAddress" />
        </div>
      </div>
      <div class="d-flex justify-content-end gap-2 mt-4">
        <button type="button" class="btn btn-outline-secondary" (click)="cancelled.emit()">Cancelar</button>
        <button type="submit" class="btn btn-primary" [disabled]="busy"><i class="bi bi-save me-1"></i>{{ client ? 'Guardar cambios' : 'Registrar cliente' }}</button>
      </div>
    </form>`,
})
export class ClientFormComponent implements OnChanges {
  @Input() client: Client | null = null;
  @Input() identification = '';
  @Input() busy = false;
  @Output() saved = new EventEmitter<ClientRequest>();
  @Output() cancelled = new EventEmitter<void>();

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
