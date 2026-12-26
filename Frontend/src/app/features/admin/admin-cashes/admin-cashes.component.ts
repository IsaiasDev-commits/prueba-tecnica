import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { applyServerErrors } from '../../../shared/utils/form-errors';
import { submission } from '../../../shared/state/submission';
import { FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { Cash } from '../../../core/models/models';
import { CashesApi } from '../../../core/api';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmService } from '../../../shared/services/confirm.service';
import { initials } from '../../../shared/utils/text';
import { AppValidators } from '../../../shared/validators/app-validators';
import { loadable } from '../../../shared/state/loadable';
import { KpiComponent } from '../../../shared/components/kpi/kpi.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ModalComponent } from '../../../shared/components/modal/modal.component';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { CashStatusComponent } from '../../../shared/components/cash-status/cash-status.component';
import { CashCapacityComponent } from '../../../shared/components/cash-capacity/cash-capacity.component';

@Component({
  selector: 'app-admin-cashes',
  templateUrl: './admin-cashes.component.html',
  imports: [
    KpiComponent,
    LoadStateComponent,
    EmptyStateComponent,
    ModalComponent,
    ReactiveFormsModule,
    FieldErrorComponent,
    CashStatusComponent,
    CashCapacityComponent,
  ],
})
export class AdminCashesComponent implements OnInit {
  private api = inject(CashesApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  /** Guarda de envío: una operación a la vez; los errores los notifica el interceptor. */
  readonly submitting = submission();
  private fb = inject(FormBuilder);
  readonly cashesState = loadable<Cash[]>([]);
  readonly cashes = this.cashesState.value;
  readonly open = signal(false);
  readonly editing = signal<Cash | null>(null);
  form = this.fb.nonNullable.group({ cashDescription: ['', [AppValidators.requiredTrim, Validators.maxLength(50)]], active: [true] });

  readonly summary = computed(() => {
    const list = this.cashes();
    return {
      total: list.length,
      active: list.filter(c => c.active).length,
      inactive: list.filter(c => !c.active).length,
      operating: list.filter(c => c.active && c.sessionUsername).length,
      available: list.filter(c => c.active && !c.sessionUsername).length,
    };
  });

  ngOnInit(): void { this.load(); }
  load(): void { this.cashesState.load(this.api.list()); }
  ini(name: string): string { return initials(name); }

  openForm(c: Cash | null): void {
    this.editing.set(c);
    this.form.reset({ cashDescription: c?.cashDescription ?? '', active: c?.active ?? true });
    this.open.set(true);
  }

  save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const body = { cashDescription: v.cashDescription.trim(), active: v.active };
    const c = this.editing();
    this.submitting.run(c ? this.api.update(c.cashId, body) : this.api.create(body), () => {
      this.toast.success('Caja guardada.');
      this.open.set(false);
      this.load();
    }, e => applyServerErrors(this.form, e));
  }

  async remove(c: Cash): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar caja', message: `Se eliminará lógicamente ${c.cashDescription} y se liberarán sus cajeros asignados.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.submitting.run(this.api.delete(c.cashId), () => { this.toast.success('Caja eliminada.'); this.load(); });
  }
}
