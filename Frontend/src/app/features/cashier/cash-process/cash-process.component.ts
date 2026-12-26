import { DatePipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { CashClientComponent } from './cash-client/cash-client.component';
import { CashDeskFacade } from './cash-desk.facade';
import { CashOperationsComponent } from './cash-operations/cash-operations.component';
import { CashQueueComponent } from './cash-queue/cash-queue.component';
import { CashCloseDialogComponent } from './cash-session-dialogs/cash-close-dialog.component';
import { CashOpenDialogComponent } from './cash-session-dialogs/cash-open-dialog.component';
import { CashSidePanelComponent } from './cash-side-panel/cash-side-panel.component';

/**
 * Procesos de caja del cajero:
 * 1) abrir la caja en exclusiva, 2) llamar turnos, 3) buscar o registrar al cliente por identificación,
 * 4) contratar, pagar, cambiar servicio, cambiar forma de pago o cancelar, 5) finalizar el turno.
 *
 * La página solo compone: el estado y las operaciones viven en CashDeskFacade (una instancia por visita) y cada
 * bloque es un componente (cola, cliente, operaciones, contratos e historial).
 */
@Component({
  selector: 'app-cash-process',
  templateUrl: './cash-process.component.html',
  providers: [CashDeskFacade],
  imports: [
    DatePipe, EmptyStateComponent, LoadStateComponent, StatusBadgeComponent,
    CashQueueComponent, CashClientComponent, CashOperationsComponent, CashSidePanelComponent, CashOpenDialogComponent,
    CashCloseDialogComponent,
  ],
})
export class CashProcessComponent implements OnInit {
  protected readonly desk = inject(CashDeskFacade);

  ngOnInit(): void { this.desk.init(); }
}
