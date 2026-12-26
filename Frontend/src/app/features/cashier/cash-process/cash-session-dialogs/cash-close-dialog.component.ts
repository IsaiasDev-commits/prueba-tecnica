import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, effect, inject, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { FieldErrorComponent } from '../../../../shared/components/field-error/field-error.component';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { MethodTotalsTableComponent } from '../../../../shared/components/method-totals-table/method-totals-table.component';
import { countDifference, differenceKind } from '../../../../shared/utils/cash-count';
import { applyServerErrors } from '../../../../shared/utils/form-errors';
import { CashDeskFacade } from '../cash-desk.facade';

/**
 * Cierre de caja con arqueo: muestra los cobros de la sesión y el efectivo esperado, pide el efectivo contado y, si no
 * cuadra, una observación (el servidor aplica la misma regla).
 */
@Component({
  selector: 'app-cash-close-dialog',
  templateUrl: './cash-close-dialog.component.html',
  imports: [ReactiveFormsModule, ModalComponent, LoadStateComponent, FieldErrorComponent, MethodTotalsTableComponent, CurrencyPipe, DatePipe],
})
export class CashCloseDialogComponent {
  protected readonly desk = inject(CashDeskFacade);
  readonly form = new FormGroup({
    declaredCash: new FormControl<number | null>(null, [Validators.required, Validators.min(0), Validators.max(99_999_999)]),
    note: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
  });
  private readonly declared = toSignal(this.form.controls.declaredCash.valueChanges, { initialValue: null });

  /** Diferencia en vivo (contado − esperado); null mientras no se haya escrito el importe. */
  readonly difference = computed(() => {
    const declared = this.declared(), summary = this.desk.closeSummary.value();
    return declared === null || declared === undefined || !summary ? null : countDifference(declared, summary.expectedCash);
  });
  readonly kind = computed(() => { const d = this.difference(); return d === null ? null : differenceKind(d); });
  readonly needsNote = computed(() => (this.difference() ?? 0) !== 0);

  constructor() {
    effect(() => { if (this.desk.closing()) untracked(() => this.form.reset()); });
  }

  submit(): void {
    const note = this.form.controls.note.value.trim();
    if (this.needsNote() && !note) this.form.controls.note.setErrors({ required: true });
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.desk.closeCash({ declaredCash: this.form.controls.declaredCash.value, note: note || null },
      error => applyServerErrors(this.form, error));
  }
}
