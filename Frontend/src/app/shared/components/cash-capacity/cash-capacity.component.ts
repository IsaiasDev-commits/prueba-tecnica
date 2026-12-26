import { Component, Input } from '@angular/core';
import { MAX_CASHIERS_PER_CASH } from '../../../core/constants/limits';

/** Cupos de cajero ocupados en una caja, como indicador visual y texto «n/máximo». */
@Component({
  selector: 'app-cash-capacity',
  templateUrl: './cash-capacity.component.html',
})
export class CashCapacityComponent {
  @Input({ required: true }) assigned = 0;
  protected readonly max = MAX_CASHIERS_PER_CASH;
  protected readonly slots = Array.from({ length: MAX_CASHIERS_PER_CASH }, (_, i) => i + 1);
}
