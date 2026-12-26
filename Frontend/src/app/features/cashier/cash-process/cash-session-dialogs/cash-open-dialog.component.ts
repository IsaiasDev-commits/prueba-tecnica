import { Component, effect, inject, untracked } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { FieldErrorComponent } from '../../../../shared/components/field-error/field-error.component';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { CashDeskFacade } from '../cash-desk.facade';

/** Apertura de caja: pide el fondo de cambio con el que empieza el cajero (0 si no lleva). */
@Component({
  selector: 'app-cash-open-dialog',
  templateUrl: './cash-open-dialog.component.html',
  imports: [ReactiveFormsModule, ModalComponent, FieldErrorComponent],
})
export class CashOpenDialogComponent {
  protected readonly desk = inject(CashDeskFacade);
  readonly form = new FormGroup({
    openingAmount: new FormControl<number | null>(0, [Validators.required, Validators.min(0), Validators.max(99_999_999)]),
  });

  constructor() {
    // Cada apertura empieza con el fondo en 0.
    effect(() => { if (this.desk.opening()) untracked(() => this.form.reset({ openingAmount: 0 })); });
  }

  submit(): void {
    const cash = this.desk.opening();
    if (!cash) return;
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.desk.openCash(cash, this.form.controls.openingAmount.value ?? 0);
  }
}
