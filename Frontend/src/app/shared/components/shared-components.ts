import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild, inject } from '@angular/core';
import { AbstractControl, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Observable } from 'rxjs';
import { ApiError, BulkResult, ROLE_IDS, User } from '../../core/models/models';
import { ToastService } from '../../core/services/core.services';
import { AppValidators, ERROR_MESSAGES } from '../validators/app-validators';

let modalSeq = 0;

/** Muestra los mensajes de validación de un control cuando fue tocado. */
@Component({
  selector: 'app-field-error',
  standalone: false,
  template: `
    @if (control && control.invalid && (control.touched || control.dirty)) {
      <div class="field-error" role="alert">
        <app-icon name="error" [size]="13" />
        <div>@for (message of messages; track message) { <div>{{ message }}</div> }</div>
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
      <div class="modal d-block" tabindex="-1" role="dialog" aria-modal="true" [attr.aria-labelledby]="titleId"
           (click)="onBackdrop($event)" (keydown.escape)="closed.emit()">
        <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable" [class.modal-lg]="size === 'lg'" [class.modal-xl]="size === 'xl'">
          <div class="modal-content" #content tabindex="-1">
            <div class="modal-header">
              <h2 class="modal-title" [id]="titleId">{{ title }}</h2>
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
  readonly titleId = `modal-title-${++modalSeq}`;

  /** Al abrirse, el foco pasa al primer campo del diálogo (o al diálogo) para la navegación por teclado. */
  @ViewChild('content') set content(ref: ElementRef<HTMLElement> | undefined) {
    if (!ref) return;
    setTimeout(() => {
      const first = ref.nativeElement.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]), select, textarea');
      (first ?? ref.nativeElement).focus();
    });
  }

  onBackdrop(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('modal')) this.closed.emit();
  }
}

/** Indicador de estado con color semántico según el código. */
@Component({
  selector: 'app-status-badge',
  standalone: false,
  template: `<span class="status" [ngClass]="css">{{ label || status }}</span>`,
})
export class StatusBadgeComponent {
  @Input() status = '';
  @Input() label = '';

  get css(): string {
    switch (this.status) {
      case 'ACT': case 'VIG': case 'ATE': case 'true': return 'status-success';
      case 'EAT': return 'status-teal';
      case 'REN': return 'status-info';
      case 'PEN': return 'status-warning';
      case 'BLO': case 'CAN': case 'ANU': return 'status-danger';
      default: return 'status-neutral';
    }
  }
}

/** Paginación en el cliente para tablas extensas (no altera los datos ni los filtros de la API). */
@Component({
  selector: 'app-paginator',
  standalone: false,
  template: `
    @if (total > 0) {
      <nav class="paginator" aria-label="Paginación">
        <span>Mostrando {{ from }}–{{ to }} de {{ total }}</span>
        @if (pages > 1) {
          <div class="d-flex align-items-center gap-2">
            <button class="btn btn-sm btn-outline-secondary" type="button" [disabled]="page <= 1" (click)="go(page - 1)">Anterior</button>
            <span>Página {{ page }} de {{ pages }}</span>
            <button class="btn btn-sm btn-outline-secondary" type="button" [disabled]="page >= pages" (click)="go(page + 1)">Siguiente</button>
          </div>
        }
      </nav>
    }`,
})
export class PaginatorComponent {
  @Input() total = 0;
  @Input() page = 1;
  @Input() pageSize = 25;
  @Output() pageChange = new EventEmitter<number>();

  get pages(): number { return Math.max(1, Math.ceil(this.total / this.pageSize)); }
  get from(): number { return this.total === 0 ? 0 : (this.page - 1) * this.pageSize + 1; }
  get to(): number { return Math.min(this.total, this.page * this.pageSize); }

  go(page: number): void { this.pageChange.emit(Math.min(Math.max(1, page), this.pages)); }
}

/** Devuelve la página solicitada de una lista. */
export function pageOf<T>(items: T[], page: number, pageSize: number): T[] {
  return items.slice((page - 1) * pageSize, page * pageSize);
}

/** Carga masiva desde .xlsx o .csv: zona de arrastre, validación del archivo y resumen de la importación. */
@Component({
  selector: 'app-bulk-upload',
  standalone: false,
  template: `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2 class="panel-title">{{ title }}</h2>
          <div class="panel-meta mt-1">Columnas: <code>{{ columns.join(', ') }}</code></div>
        </div>
        <button class="btn btn-sm btn-ghost-primary" type="button" (click)="downloadTemplate()">Descargar plantilla CSV</button>
      </div>
      <div class="panel-body">
        <label class="dropzone mb-0" [class.is-over]="dragOver" [for]="inputId"
               (dragover)="$event.preventDefault(); dragOver = true" (dragleave)="dragOver = false" (drop)="onDrop($event)">
          <span class="dz-icon"><app-icon name="upload" [size]="18" /></span>
          <span class="dz-text">
            @if (file) { <span class="dz-file">{{ file.name }}</span> · {{ (file.size / 1024) | number: '1.0-1' }} KB }
            @else { <span class="fw-medium">Arrastre el archivo aquí</span> o selecciónelo desde su equipo. Formatos .xlsx o .csv, máximo 5 MB. }
          </span>
          <input #fileInput [id]="inputId" type="file" class="form-control form-control-sm w-auto" accept=".xlsx,.csv" (change)="onFile($event)" />
          <button class="btn btn-sm btn-primary" type="button" [disabled]="!file || busy" [attr.aria-busy]="busy"
                  (click)="$event.preventDefault(); submit(); fileInput.value = ''">
            @if (busy) { <span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span> }
            Cargar archivo
          </button>
        </label>
        @if (fileError) { <div class="field-error mt-2" role="alert"><app-icon name="error" [size]="13" />{{ fileError }}</div> }

        @if (result) {
          <div class="import-result fade-in" role="status">
            <div class="import-summary">
              <div class="cell"><div class="l">Filas procesadas</div><div class="v">{{ result.totalRows }}</div></div>
              <div class="cell"><div class="l">Registradas</div><div class="v text-success">{{ result.created }}</div></div>
              <div class="cell"><div class="l">Con errores</div><div class="v" [class.text-danger]="result.errors.length">{{ result.errors.length }}</div></div>
            </div>
            @if (result.errors.length) {
              <div class="table-responsive table-scroll mt-3 border rounded" style="max-height: 260px">
                <table class="table table-sm data-table">
                  <thead><tr><th style="width: 80px">Fila</th><th>Detalle del error</th></tr></thead>
                  <tbody>@for (e of result.errors; track e.row) { <tr><td class="text-mono">{{ e.row }}</td><td>{{ e.message }}</td></tr> }</tbody>
                </table>
              </div>
            }
          </div>
        }
      </div>
    </section>`,
})
export class BulkUploadComponent {
  @Input() title = 'Carga masiva';
  @Input() columns: string[] = [];
  @Input() sample: string[] = [];
  @Input({ required: true }) uploader!: (file: File) => Observable<BulkResult>;
  @Output() uploaded = new EventEmitter<BulkResult>();

  private toast = inject(ToastService);
  readonly inputId = `bulk-file-${++modalSeq}`;
  file: File | null = null;
  dragOver = false;
  fileError = '';
  busy = false;
  result: BulkResult | null = null;

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver = false;
    this.select(event.dataTransfer?.files?.[0] ?? null);
  }

  onFile(event: Event): void {
    this.select((event.target as HTMLInputElement).files?.[0] ?? null);
  }

  private select(file: File | null): void {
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
      <fieldset class="form-section">
        <legend class="form-section-title w-100">Cuenta</legend>
        <div class="row g-3">
          <div class="col-md-6">
            <label class="form-label" [for]="id + 'username'">Usuario<span class="req">*</span></label>
            <input class="form-control" [id]="id + 'username'" formControlName="username" maxlength="20" autocomplete="off"
                   [class.is-invalid]="invalid('username')" />
            <div class="form-text">8 a 20 caracteres, letras y al menos un número.</div>
            <app-field-error [control]="form.get('username')" />
          </div>
          <div class="col-md-6">
            <label class="form-label" [for]="id + 'rol'">Rol<span class="req">*</span></label>
            <select class="form-select" [id]="id + 'rol'" formControlName="rolId" [class.is-invalid]="invalid('rolId')">
              <option [ngValue]="roleIds.manager">Gestor</option>
              <option [ngValue]="roleIds.cashier">Cajero</option>
            </select>
            <app-field-error [control]="form.get('rolId')" />
          </div>
        </div>
      </fieldset>
      <fieldset class="form-section">
        <legend class="form-section-title w-100">Datos personales</legend>
        <div class="row g-3">
          <div class="col-md-6">
            <label class="form-label" [for]="id + 'fullName'">Nombre completo<span class="req">*</span></label>
            <input class="form-control" [id]="id + 'fullName'" formControlName="fullName" maxlength="100" [class.is-invalid]="invalid('fullName')" />
            <app-field-error [control]="form.get('fullName')" />
          </div>
          <div class="col-md-6">
            <label class="form-label" [for]="id + 'email'">Correo electrónico<span class="req">*</span></label>
            <input class="form-control" [id]="id + 'email'" type="email" formControlName="email" maxlength="100" [class.is-invalid]="invalid('email')" />
            <app-field-error [control]="form.get('email')" />
          </div>
        </div>
      </fieldset>
      <fieldset class="form-section">
        <legend class="form-section-title w-100">Seguridad</legend>
        <div class="row g-3">
          <div class="col-md-6">
            <label class="form-label" [for]="id + 'password'">
              Contraseña @if (!user) { <span class="req">*</span> }
            </label>
            <input class="form-control" [id]="id + 'password'" type="password" formControlName="password" maxlength="30" autocomplete="new-password"
                   [class.is-invalid]="invalid('password')" />
            <div class="form-text">
              {{ user ? 'Déjela vacía para conservar la actual. ' : '' }}8 a 30 caracteres, al menos un número y una mayúscula.
            </div>
            <app-field-error [control]="form.get('password')" />
          </div>
        </div>
      </fieldset>
      <div class="form-actions">
        <button type="button" class="btn btn-outline-secondary" (click)="cancelled.emit()">Cancelar</button>
        <button type="submit" class="btn btn-primary" [disabled]="busy">{{ user ? 'Guardar cambios' : 'Registrar usuario' }}</button>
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
  readonly id = `uf${++modalSeq}-`;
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
