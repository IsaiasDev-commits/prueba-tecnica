import { Component, Input } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { MethodTotal } from '../../../core/models/models';

/** Cobros de una sesión de caja por forma de pago, con la fila de total. */
@Component({
  selector: 'app-method-totals-table',
  templateUrl: './method-totals-table.component.html',
  imports: [CurrencyPipe],
})
export class MethodTotalsTableComponent {
  @Input({ required: true }) rows: readonly MethodTotal[] = [];
  @Input({ required: true }) count = 0;
  @Input({ required: true }) total = 0;
  @Input() totalLabel = 'Total';
}
