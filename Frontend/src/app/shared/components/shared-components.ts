import { HttpErrorResponse } from '@angular/common/http';
import { Component, EventEmitter, Input, OnChanges, Output, inject } from '@angular/core';
import { AbstractControl, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Observable } from 'rxjs';
import { ApiError, BulkResult, ROLE_IDS, User } from '../../core/models/models';
import { ToastService } from '../../core/services/core.services';
import { AppValidators, ERROR_MESSAGES } from '../validators/app-validators';

/** Muestra los mensajes de validación de un control cuando fue tocado. */
@Component({
  selector: 'app-field-error',
  standalone: false,
  template: `
    @if (control && control.invalid && (control.touched || control.dirty)) {
      <div class="invalid-feedback d-block">
        @for (message of messages; track message) { <div>{{ message }}</div> }
      </div>
    }`,
})
export class FieldErrorComponent {
  @Input() control: AbstractControl | null = null;

  get messages(): string[] {
    const errors = this.control?.errors ?? {};
    return Object.entries(errors).map(([key, value]) => (ERROR_MESSAGES[key] ? ERROR_MESSAGES[key](value) : 'Valor inválido.'));
  }
}

/** Modal Bootstrap controlado por Angular (sin dependencias de jQuery/JS de Bootstrap). */
@Component({
  selector: 'app-modal',
  standalone: false,
  template: `
    @if (open) {
      <div class="modal d-block" tabindex="-1" role="dialog" (click)="onBackdrop($event)">
        <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable" [class.modal-lg]="size === 'lg'" [class.modal-xl]="size === 'xl'">
          <div class="modal-content shadow">
            <div class="modal-header">
              <h5 class="modal-title">{{ title }}</h5>
              <button type="button" class="btn-close" aria-label="Cerrar" (click)="closed.emit()"></button>
            </div>
            <div class="modal-body"><ng-content></ng-content></div>
            <ng-content select="[modal-footer]"></ng-content>
          </div>
        </div>
      </div>
      <div class="modal-backdrop show"></div>
    }`,
})
export class ModalComponent {
  @Input() open = false;
  @Input() title = '';
  @Input() size: 'md' | 'lg' | 'xl' = 'md';
  @Output() closed = new EventEmitter<void>();

  onBackdrop(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('modal')) this.closed.emit();
  }
}

/** Insignia de color según el estado. */
@Component({
  selector: 'app-status-badge',
  standalone: false,
  template: `<span class="badge rounded-pill" [ngClass]="css">{{ label || status }}</span>`,
})
export class StatusBadgeComponent {
  @Input() status = '';
  @Input() label = '';

  get css(): string {
    switch (this.status) {
      case 'ACT': case 'VIG': case 'ATE': case 'true': return 'text-bg-success';
      case 'REN': return 'text-bg-primary';
      case 'PEN': return 'text-bg-warning';
      case 'EAT': return 'text-bg-info';
      case 'BLO': case 'CAN': case 'ANU': return 'text-bg-danger';
      default: return 'text-bg-secondary';
    }
  }
}

/** Carga masiva desde .xlsx o .csv con resumen de filas creadas y errores. */
@Component({
  selector: 'app-bulk-upload',
  standalone: false,
  template: `
    <div class="card border-0 shadow-sm">
      <div class="card-body">
        <h6 class="card-title"><i class="bi bi-file-earmark-spreadsheet me-1"></i>{{ title }}</h6>
        <p class="small text-muted mb-2">Columnas: <code>{{ columns.join(', ') }}</code></p>
        <div class="d-flex flex-wrap gap-2 align-items-center">
          <input #fileInput type="file" class="form-control form-control-sm w-auto" accept=".xlsx,.csv" (change)="onFile($event)" />
          <button class="btn btn-sm btn-primary" [disabled]="!file || busy" (click)="submit(); fileInput.value = ''">
            <i class="bi bi-upload me-1"></i>Cargar
          </button>
          <button class="btn btn-sm btn-outline-secondary" type="button" (click)="downloadTemplate()">
            <i class="bi bi-download me-1"></i>Plantilla CSV
          </button>
        </div>
        @if (fileError) { <div class="text-danger small mt-2">{{ fileError }}</div> }
        @if (result) {
          <div class="alert mt-3 mb-0" [ngClass]="result.errors.length ? 'alert-warning' : 'alert-success'">
            Filas procesadas: <strong>{{ result.totalRows }}</strong> · Registradas: <strong>{{ result.created }}</strong>
            · Con errores: <strong>{{ result.errors.length }}</strong>
            @if (result.errors.length) {
              <ul class="small mb-0 mt-2">
                @for (e of result.errors; track e.row) { <li>Fila {{ e.row }}: {{ e.message }}</li> }
              </ul>
            }
          </div>
        }
      </div>
    </div>`,
})
export class BulkUploadComponent {
  @Input() title = 'Carga masiva';
  @Input() columns: string[] = [];
  @Input() sample: string[] = [];
  @Input({ required: true }) uploader!: (file: File) => Observable<BulkResult>;
  @Output() uploaded = new EventEmitter<BulkResult>();

  private toast = inject(ToastService);
  file: File | null = null;
  fileError = '';
  busy = false;
  result: BulkResult | null = null;

  onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.fileError = '';
    this.file = null;
    if (!file) return;
    const ext = file.name.toLowerCase().split('.').pop();
    if (ext !== 'xlsx' && ext !== 'csv') { this.fileError = 'Seleccione un archivo .xlsx o .csv.'; return; }
    if (file.size > 5 * 1024 * 1024) { this.fileError = 'El archivo no puede superar 5 MB.'; return; }
    this.file = file;
  }

  submit(): void {
    if (!this.file) return;
    this.busy = true;
    this.uploader(this.file).subscribe({
      next: result => {
        this.result = result;
        this.busy = false;
        this.file = null;
        if (result.created > 0) this.toast.success(`Se registraron ${result.created} de ${result.totalRows} filas.`);
        else this.toast.warning('No se registró ninguna fila. Revise los errores.');
        this.uploaded.emit(result);
      },
      error: () => { this.busy = false; },
    });
  }

  downloadTemplate(): void {
    const content = [this.columns.join(','), this.sample.join(',')].join('\n');
    const url = URL.createObjectURL(new Blob(['﻿' + content], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
}

/** Aplica los errores de validación del backend (campo → mensajes) a los controles del formulario. */
export function applyServerErrors(form: FormGroup, error: HttpErrorResponse): void {
  const api = error.error as ApiError | null;
  if (!api?.errors) return;
  for (const [field, messages] of Object.entries(api.errors)) {
    const control = form.get(field.charAt(0).toLowerCase() + field.slice(1));
    if (control) {
      control.setErrors({ ...(control.errors ?? {}), server: messages.join(' ') });
      control.markAsTouched();
    }
  }
}

/** Formulario de creación / edición de usuarios Gestor y Cajero. */
@Component({
  selector: 'app-user-form',
  standalone: false,
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <div class="row g-3">
        <div class="col-md-6">
          <label class="form-label">Usuario *</label>
          <input class="form-control" formControlName="username" maxlength="20" autocomplete="off"
                 [class.is-invalid]="invalid('username')" />
          <app-field-error [control]="form.get('username')" />
        </div>
        <div class="col-md-6">
          <label class="form-label">Rol *</label>
          <select class="form-select" formControlName="rolId" [class.is-invalid]="invalid('rolId')">
            <option [ngValue]="roleIds.manager">Gestor</option>
            <option [ngValue]="roleIds.cashier">Cajero</option>
          </select>
          <app-field-error [control]="form.get('rolId')" />
        </div>
        <div class="col-md-6">
          <label class="form-label">Nombre completo *</label>
          <input class="form-control" formControlName="fullName" maxlength="100" [class.is-invalid]="invalid('fullName')" />
          <app-field-error [control]="form.get('fullName')" />
        </div>
        <div class="col-md-6">
          <label class="form-label">Correo *</label>
          <input class="form-control" type="email" formControlName="email" maxlength="100" [class.is-invalid]="invalid('email')" />
          <app-field-error [control]="form.get('email')" />
        </div>
        <div class="col-md-6">
          <label class="form-label">Contraseña {{ user ? '(dejar vacío para no cambiar)' : '*' }}</label>
          <input class="form-control" type="password" formControlName="password" maxlength="30" autocomplete="new-password"
                 [class.is-invalid]="invalid('password')" />
          <app-field-error [control]="form.get('password')" />
        </div>
      </div>
      <div class="d-flex justify-content-end gap-2 mt-4">
        <button type="button" class="btn btn-outline-secondary" (click)="cancelled.emit()">Cancelar</button>
        <button type="submit" class="btn btn-primary" [disabled]="busy">
          <i class="bi bi-save me-1"></i>{{ user ? 'Guardar cambios' : 'Registrar usuario' }}
        </button>
      </div>
    </form>`,
})
export class UserFormComponent implements OnChanges {
  @Input() user: User | null = null;
  @Input() busy = false;
  @Output() saved = new EventEmitter<{ username: string; fullName: string; email: string; password: string; rolId: number }>();
  @Output() cancelled = new EventEmitter<void>();

  private fb = inject(FormBuilder);
  readonly roleIds = ROLE_IDS;
  form = this.build();

  ngOnChanges(): void {
    this.form = this.build();
    if (this.user) {
      this.form.patchValue({ username: this.user.username, fullName: this.user.fullName, email: this.user.email, rolId: this.user.rolId });
    }
  }

  invalid(name: string): boolean {
    const c = this.form.get(name);
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.saved.emit({ username: v.username.trim(), fullName: v.fullName.trim(), email: v.email.trim(), password: v.password, rolId: v.rolId });
  }

  private build() {
    const passwordValidators = this.user
      ? [AppValidators.password]
      : [Validators.required, AppValidators.password];
    return this.fb.nonNullable.group({
      username: ['', [Validators.required, AppValidators.username]],
      fullName: ['', [AppValidators.requiredTrim, Validators.maxLength(100)]],
      email: ['', [Validators.required, AppValidators.email, Validators.maxLength(100)]],
      password: ['', passwordValidators],
      rolId: [ROLE_IDS.cashier, [Validators.required]],
    });
  }
}
