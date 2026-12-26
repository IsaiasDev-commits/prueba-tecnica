import { Component, inject } from '@angular/core';
import { TurnStatus } from '../../../../core/constants/statuses';
import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { StatusBadgeComponent } from '../../../../shared/components/status-badge/status-badge.component';
import { CashDeskFacade } from '../cash-desk.facade';

/** Cola del día de la caja abierta: llamar al siguiente turno pendiente. */
@Component({
  selector: 'app-cash-queue',
  templateUrl: './cash-queue.component.html',
  host: { class: 'ws-queue' },
  imports: [EmptyStateComponent, LoadStateComponent, StatusBadgeComponent],
})
export class CashQueueComponent {
  protected readonly TurnStatus = TurnStatus;
  protected readonly desk = inject(CashDeskFacade);
}
