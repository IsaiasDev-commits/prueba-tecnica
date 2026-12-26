import { CurrencyPipe, DatePipe, NgClass } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ContractStatus } from '../../../../core/constants/statuses';
import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { StatusBadgeComponent } from '../../../../shared/components/status-badge/status-badge.component';
import { CashDeskFacade } from '../cash-desk.facade';

const CONTRACT_CLASSES: Readonly<Record<string, string>> = {
  [ContractStatus.Current]: 'is-active',
  [ContractStatus.Renewal]: 'is-renewal',
  [ContractStatus.Replaced]: 'is-replaced',
  [ContractStatus.Cancelled]: 'is-cancelled',
};

/** Columna lateral: contratos del cliente atendido e historial de atenciones del turno. */
@Component({
  selector: 'app-cash-side-panel',
  templateUrl: './cash-side-panel.component.html',
  // El propio elemento es la columna lateral: sus dos paneles son hijos directos de la rejilla.
  host: { class: 'ws-col ws-side' },
  imports: [NgClass, CurrencyPipe, DatePipe, EmptyStateComponent, LoadStateComponent, StatusBadgeComponent],
})
export class CashSidePanelComponent {
  protected readonly desk = inject(CashDeskFacade);

  contractClass(statusId: string): string { return CONTRACT_CLASSES[statusId] ?? ''; }
}
