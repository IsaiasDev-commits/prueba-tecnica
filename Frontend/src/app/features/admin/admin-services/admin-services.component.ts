import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { applyServerErrors } from '../../../shared/utils/form-errors';
import { submission } from '../../../shared/state/submission';
import { FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { InternetService } from '../../../core/models/models';
import { ServicesApi } from '../../../core/api';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmService } from '../../../shared/services/confirm.service';
import { AppValidators } from '../../../shared/validators/app-validators';
import { loadable } from '../../../shared/state/loadable';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ModalComponent } from '../../../shared/components/modal/modal.component';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { CurrencyPipe } from '@angular/common';

@Component({
  selector: 'app-admin-services',
  templateUrl: './admin-services.component.html',
  imports: [
    LoadStateComponent,
    StatusBadgeComponent,
    EmptyStateComponent,
    ModalComponent,
    ReactiveFormsModule,
    FieldErrorComponent,
    CurrencyPipe,
  ],
})
export class AdminServicesComponent implements OnInit {
  private api = inject(ServicesApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  /** Guarda de envío: una operación a la vez; los errores los notifica el interceptor. */
  readonly submitting = submission();
  private fb = inject(FormBuilder);
  readonly servicesState = loadable<InternetService[]>([]);
  readonly services = this.servicesState.value;
  readonly view = signal<'all' | 'active' | 'inactive'>('all');
  readonly open = signal(false);
  readonly editing = signal<InternetService | null>(null);
  readonly activeCount = computed(() => this.services().filter(s => s.active).length);
  readonly visible = computed(() => this.services().filter(s => this.view() === 'all' || (this.view() === 'active') === s.active));
  form = this.fb.nonNullable.group({
    serviceName: ['', [AppValidators.requiredTrim, Validators.maxLength(100)]],
    serviceDescription: ['', [AppValidators.requiredTrim, Validators.maxLength(150)]],
    speedMbps: [100, [Validators.required, Validators.min(1), Validators.max(100000)]],
    price: [20, [Validators.required, Validators.min(0.01)]],
    active: [true],
    devices: [''],
  });

  ngOnInit(): void { this.load(); }
  load(): void { this.servicesState.load(this.api.list()); }
  bad(name: keyof typeof this.form.controls): boolean { const c = this.form.controls[name]; return c.invalid && c.touched; }

  openForm(s: InternetService | null): void {
    this.editing.set(s);
    this.form.reset({
      serviceName: s?.serviceName ?? '', serviceDescription: s?.serviceDescription ?? '', speedMbps: s?.speedMbps ?? 100,
      price: s?.price ?? 20, active: s?.active ?? true, devices: s?.devices.map(d => d.deviceName).join(', ') ?? '',
    });
    this.open.set(true);
  }

  save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const body = {
      serviceName: v.serviceName.trim(), serviceDescription: v.serviceDescription.trim(), speedMbps: v.speedMbps, price: v.price,
      active: v.active, devices: v.devices.split(',').map(d => d.trim()).filter(d => d.length > 0),
    };
    const s = this.editing();
    this.submitting.run(s ? this.api.update(s.serviceId, body) : this.api.create(body), () => {
      this.toast.success('Servicio guardado.');
      this.open.set(false);
      this.load();
    }, e => applyServerErrors(this.form, e));
  }

  async remove(s: InternetService): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar servicio', message: `Se eliminará lógicamente el plan ${s.serviceName}. No es posible si tiene contratos vigentes.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.submitting.run(this.api.delete(s.serviceId), () => { this.toast.success('Servicio eliminado.'); this.load(); });
  }
}
