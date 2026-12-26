import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, OnChanges, inject, input } from '@angular/core';
import { ClientsApi, PaymentsApi } from '../../../core/api';
import { ClientHistoryEvent, ClientHistoryKind } from '../../../core/models/models';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { PaginatorComponent } from '../../../shared/components/paginator/paginator.component';
import { serverPage } from '../../../shared/state/server-page';
import { submission } from '../../../shared/state/submission';
import { receiptFileName, saveBlob } from '../../../shared/utils/download';

/** Eventos por página: el historial se lee de 10 en 10, del más reciente al más antiguo. */
export const HISTORY_PAGE_SIZE = 10;

const LABELS: Record<ClientHistoryKind, { tone: string; label: (e: ClientHistoryEvent) => string }> = {
  'client.created': { tone: 'status-neutral', label: () => 'Cliente registrado' },
  'contract.created': {
    tone: 'status-info',
    label: e => (e.relatedId ? `Cambio de servicio: contrato N.º ${e.contractId} (sustituye al N.º ${e.relatedId})` : `Contrato N.º ${e.contractId}`),
  },
  'contract.cancelled': { tone: 'status-warning', label: e => `Contrato N.º ${e.contractId} cancelado` },
  payment: { tone: 'status-success', label: e => `Pago N.º ${e.paymentId} del contrato N.º ${e.contractId}` },
  'payment.voided': { tone: 'status-danger', label: e => `Pago N.º ${e.paymentId} anulado` },
  attention: { tone: 'status-teal', label: e => e.title ?? 'Atención' },
};

/**
 * Historial del cliente: contratos (altas, cambios de servicio, cancelaciones), pagos y anulaciones, y atenciones,
 * paginado en el servidor. Cada pago ofrece su comprobante en PDF.
 */
@Component({
  selector: 'app-client-history',
  templateUrl: './client-history.component.html',
  imports: [LoadStateComponent, PaginatorComponent, CurrencyPipe, DatePipe],
})
export class ClientHistoryComponent implements OnChanges {
  private readonly api = inject(ClientsApi);
  private readonly paymentsApi = inject(PaymentsApi);
  readonly clientId = input.required<number>();
  readonly events = serverPage<ClientHistoryEvent>((page, size) => this.api.history(this.clientId(), page, size), HISTORY_PAGE_SIZE);
  readonly downloading = submission();
  readonly labels = LABELS;

  ngOnChanges(): void { this.events.reset(); }

  downloadReceipt(paymentId: number): void {
    this.downloading.run(this.paymentsApi.receipt(paymentId), blob => saveBlob(blob, receiptFileName(paymentId)));
  }
}
